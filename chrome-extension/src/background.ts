import { saveMemory } from './lib/api';
import { isSavableUrl, type Capture } from './lib/capture';
import { showNotification } from './lib/notifications';
import { MESSAGE_TYPES, type ArticleContent, type ToastVariant } from './lib/messages';
import { isTwitterUrl, parseTwitterThread, type ParsedThread } from './lib/twitter-parser';

const MENU_IDS = {
  SAVE_PAGE: 'save-page',
  SAVE_ARTICLE: 'save-article',
  SAVE_LINK: 'save-link',
  SAVE_SELECTION: 'save-selection',
  SAVE_IMAGE: 'save-image',
} as const;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_IDS.SAVE_PAGE, title: 'Save page to Total Recall', contexts: ['page'] });
    chrome.contextMenus.create({ id: MENU_IDS.SAVE_ARTICLE, title: 'Save article to Total Recall (pick the area)…', contexts: ['page'] });
    chrome.contextMenus.create({ id: MENU_IDS.SAVE_LINK, title: 'Save link to Total Recall', contexts: ['link'] });
    chrome.contextMenus.create({ id: MENU_IDS.SAVE_SELECTION, title: 'Save selection to Total Recall', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU_IDS.SAVE_IMAGE, title: 'Save image to Total Recall', contexts: ['image'] });
  });
});

function toast(tabId: number | undefined, text: string, variant: ToastVariant) {
  if (!tabId) return;
  chrome.tabs.sendMessage(tabId, { type: MESSAGE_TYPES.TOAST, payload: { text, variant } }, () => {
    // No content script on this page (chrome://, the Web Store): the notification is enough
    void chrome.runtime.lastError;
  });
}

/** Saves and tells the user how it went (a toast on the page and a notification) */
async function save(tab: chrome.tabs.Tab | undefined, capture: Capture, imageUrl?: string, done = 'Saved to Total Recall') {
  try {
    await saveMemory(capture, imageUrl);
    showNotification('Total Recall', done, { tabId: tab?.id });
    toast(tab?.id, done, 'success');
  } catch (error) {
    console.error('[Total Recall] save failed', error);
    const message = error instanceof Error ? error.message : 'Something went wrong';
    showNotification('Total Recall', `Not saved: ${message}`);
    toast(tab?.id, `Not saved: ${message}`, 'error');
  }
}

/** Reads an X / Twitter thread from the open page (the server can't download X) */
async function readThread(tabId: number, url: string): Promise<ParsedThread | null> {
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: parseTwitterThread, args: [url] });
    return (result?.result as ParsedThread | null) ?? null;
  } catch (error) {
    console.error('[Total Recall] thread parser', error);
    return null;
  }
}

async function handleContextClick(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) {
  const pageUrl = info.pageUrl || tab?.url;
  if (!isSavableUrl(pageUrl)) {
    showNotification('Total Recall', 'Only web pages (http and https) can be saved');
    return;
  }

  switch (info.menuItemId) {
    case MENU_IDS.SAVE_PAGE:
      return save(tab, { kind: 'link', url: pageUrl!, title: tab?.title });

    case MENU_IDS.SAVE_ARTICLE:
      // The content script lets the user pick the area, then sends ARTICLE_SELECTED
      if (!tab?.id) return;
      toast(tab.id, 'Click the article on the page (Esc to cancel)', 'info');
      chrome.tabs.sendMessage(tab.id, { type: MESSAGE_TYPES.START_ARTICLE_SELECTION }, () => {
        if (chrome.runtime.lastError) showNotification('Total Recall', 'Reload the page and try again');
      });
      return;

    case MENU_IDS.SAVE_LINK: {
      const url = info.linkUrl || pageUrl!;
      if (!isSavableUrl(url)) {
        showNotification('Total Recall', 'Only web links (http and https) can be saved');
        return;
      }
      if (isTwitterUrl(url) && tab?.id) {
        toast(tab.id, 'Reading the thread…', 'info');
        const thread = await readThread(tab.id, url);
        if (thread) return save(tab, { kind: 'link', url, title: thread.title, content: thread.htmlContent }, undefined, 'Thread saved to Total Recall');
      }
      return save(tab, { kind: 'link', url });
    }

    case MENU_IDS.SAVE_SELECTION:
      if (!info.selectionText?.trim()) return;
      return save(tab, { kind: 'quote', text: info.selectionText, pageUrl: pageUrl!, title: tab?.title });

    case MENU_IDS.SAVE_IMAGE:
      if (!info.srcUrl) {
        showNotification('Total Recall', 'Couldn’t get the picture’s address');
        return;
      }
      return save(tab, { kind: 'image', pageUrl: pageUrl! }, info.srcUrl);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void handleContextClick(info, tab);
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type === MESSAGE_TYPES.ARTICLE_SELECTED) {
    const article = message.payload as ArticleContent;
    const url = sender.tab?.url;
    if (!isSavableUrl(url)) return;
    toast(sender.tab?.id, 'Saving the article…', 'info');
    void save(sender.tab, { kind: 'link', url: url!, title: article.title, content: article.html }, undefined, 'Article saved to Total Recall');
  } else if (message.type === MESSAGE_TYPES.ARTICLE_SELECTION_CANCELLED) {
    toast(sender.tab?.id, 'Cancelled', 'info');
  }
});
