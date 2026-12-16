/**
 * Picking the article on a page (like Evernote's Web Clipper): the element under the pointer
 * is highlighted, a click sends its cleaned-up HTML to the background script. Esc cancels.
 */

import { MESSAGE_TYPES, type ArticleContent } from '../lib/messages';

let isSelectionMode = false;
let overlay: HTMLDivElement | null = null;
let currentHighlightedElement: HTMLElement | null = null;
let cancelButton: HTMLButtonElement | null = null;

function createOverlay(): HTMLDivElement {
  const div = document.createElement('div');
  div.id = 'total-recall-article-selector-overlay';
  div.style.cssText = `
    position: absolute;
    pointer-events: none;
    border: 2px solid #3b82f6;
    background: rgba(59, 130, 246, 0.1);
    z-index: 999999;
    transition: all 0.1s ease;
  `;
  document.body.appendChild(div);
  return div;
}

function cancel() {
  stopSelection();
  chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ARTICLE_SELECTION_CANCELLED });
}

function createCancelButton(): HTMLButtonElement {
  const button = document.createElement('button');
  button.id = 'total-recall-cancel-selection';
  button.textContent = '✕ Cancel';
  button.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    z-index: 1000000;
    padding: 12px 20px;
    background: #ef4444;
    color: white;
    border: none;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
    transition: all 0.2s;
  `;
  button.addEventListener('mouseenter', () => {
    button.style.background = '#dc2626';
    button.style.transform = 'scale(1.05)';
  });
  button.addEventListener('mouseleave', () => {
    button.style.background = '#ef4444';
    button.style.transform = 'scale(1)';
  });
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    cancel();
  });
  document.body.appendChild(button);
  return button;
}

function highlightElement(element: HTMLElement) {
  if (!overlay) return;
  const rect = element.getBoundingClientRect();
  overlay.style.top = `${rect.top + window.scrollY}px`;
  overlay.style.left = `${rect.left + window.scrollX}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  overlay.style.display = 'block';
  currentHighlightedElement = element;
}

function hideOverlay() {
  if (overlay) overlay.style.display = 'none';
  currentHighlightedElement = null;
}

function handleMouseMove(e: MouseEvent) {
  if (!isSelectionMode) return;
  const target = e.target as HTMLElement;
  // Our own overlay and button aren't part of the page
  if (
    target.id?.includes('total-recall') ||
    target.closest('#total-recall-article-selector-overlay') ||
    target.closest('#total-recall-cancel-selection')
  ) {
    hideOverlay();
    return;
  }
  highlightElement(target);
}

function handleClick(e: MouseEvent) {
  if (!isSelectionMode || !currentHighlightedElement) return;
  e.preventDefault();
  e.stopPropagation();
  const article = extractArticle(currentHighlightedElement);
  stopSelection();
  chrome.runtime.sendMessage({ type: MESSAGE_TYPES.ARTICLE_SELECTED, payload: article });
}

function handleKeyDown(e: KeyboardEvent) {
  if (isSelectionMode && e.key === 'Escape') {
    e.preventDefault();
    cancel();
  }
}

/** Tags kept from the page; everything else is unwrapped (its text stays). The server sanitizes again. */
const ALLOWED_TAGS = new Set([
  'P', 'BR', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'HR', 'PRE',
  'UL', 'OL', 'LI',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
  'STRONG', 'B', 'EM', 'I', 'U', 'S', 'CODE',
  'A', 'IMG',
  'DIV', 'SPAN',
]);

/** A copy of the element with only the allowed tags and no attributes but href / src / alt */
function simplify(element: HTMLElement): HTMLElement {
  const result = document.createElement('div');

  function processNode(node: Node, parent: HTMLElement) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent?.trim()) parent.appendChild(document.createTextNode(node.textContent));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (!ALLOWED_TAGS.has(tag)) {
      el.childNodes.forEach((child) => processNode(child, parent));
      return;
    }
    const copy = document.createElement(tag.toLowerCase());
    if (tag === 'A' && el.hasAttribute('href')) copy.setAttribute('href', el.getAttribute('href') ?? '');
    if (tag === 'IMG') {
      if (el.hasAttribute('src')) copy.setAttribute('src', el.getAttribute('src') ?? '');
      if (el.hasAttribute('alt')) copy.setAttribute('alt', el.getAttribute('alt') ?? '');
    }
    if (tag === 'IMG' || tag === 'BR' || tag === 'HR') {
      parent.appendChild(copy);
      return;
    }
    el.childNodes.forEach((child) => processNode(child, copy));
    if (copy.textContent?.trim() || copy.childNodes.length > 0) parent.appendChild(copy);
  }

  element.childNodes.forEach((child) => processNode(child, result));
  return result;
}

function extractArticle(element: HTMLElement): ArticleContent {
  const clone = element.cloneNode(true) as HTMLElement;

  // Scripts, styles, navigation, sidebars, ads
  clone.querySelectorAll('script, style, noscript, iframe').forEach((el) => el.remove());
  const unwanted = [
    'nav', 'header', 'footer', 'aside',
    '.sidebar', '.menu', '.navigation', '.ads', '.advertisement',
    '[role="navigation"]', '[role="complementary"]', '[role="banner"]',
  ];
  unwanted.forEach((selector) => clone.querySelectorAll(selector).forEach((el) => el.remove()));

  // Absolute addresses before the attributes are dropped
  clone.querySelectorAll('img').forEach((img) => {
    if (img.src) img.setAttribute('src', new URL(img.src, window.location.href).href);
    img.removeAttribute('srcset');
  });
  clone.querySelectorAll('a').forEach((link) => {
    if (link.href) link.setAttribute('href', new URL(link.href, window.location.href).href);
  });

  const clean = simplify(clone);
  const title = clean.querySelector('h1')?.textContent?.trim() || document.title || 'Article';
  return {
    html: clean.innerHTML,
    text: clean.textContent?.trim() ?? '',
    title,
    imageCount: clean.querySelectorAll('img').length,
  };
}

export function startSelection() {
  if (isSelectionMode) return;
  isSelectionMode = true;
  overlay = createOverlay();
  cancelButton = createCancelButton();
  document.addEventListener('mousemove', handleMouseMove, true);
  document.addEventListener('click', handleClick, true);
  document.addEventListener('keydown', handleKeyDown, true);
  document.body.style.cursor = 'crosshair';
}

export function stopSelection() {
  if (!isSelectionMode) return;
  isSelectionMode = false;
  overlay?.remove();
  overlay = null;
  cancelButton?.remove();
  cancelButton = null;
  document.removeEventListener('mousemove', handleMouseMove, true);
  document.removeEventListener('click', handleClick, true);
  document.removeEventListener('keydown', handleKeyDown, true);
  document.body.style.cursor = '';
  currentHighlightedElement = null;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === MESSAGE_TYPES.START_ARTICLE_SELECTION) {
    startSelection();
    sendResponse({ success: true });
  } else if (message.type === MESSAGE_TYPES.STOP_ARTICLE_SELECTION) {
    stopSelection();
    sendResponse({ success: true });
  }
  return true;
});
