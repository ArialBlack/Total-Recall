const ICON_PATH = 'icons/icon-128.png';
const BADGE_TIMEOUT_MS = 3000;

interface NotificationOptions {
  tabId?: number;
}

export function showNotification(title: string, message: string, options?: NotificationOptions) {
  const iconUrl = chrome.runtime.getURL(ICON_PATH);

  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl,
      title,
      message,
      priority: 0,
    });
  } catch (error) {
    console.warn('[Total Recall] notifications.create failed', error);
  }

  if (chrome.action?.setBadgeText) {
    const badgeTarget = typeof options?.tabId === 'number' ? { tabId: options.tabId } : {};
    chrome.action.setBadgeBackgroundColor({ color: '#16a34a', ...badgeTarget });
    chrome.action.setBadgeText({ text: '✓', ...badgeTarget });

    setTimeout(() => {
      chrome.action.setBadgeText({ text: '', ...badgeTarget });
    }, BADGE_TIMEOUT_MS);
  }
}
