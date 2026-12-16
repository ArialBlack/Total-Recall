import { MESSAGE_TYPES, ToastVariant, ToastMessage } from '../lib/messages';

const CONTAINER_ID = '__total_recall_toast_container';
const STYLE_ID = '__total_recall_toast_styles';
const DISPLAY_DURATION_MS = 3000;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) {
    return;
  }

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${CONTAINER_ID} {
      position: fixed;
      inset: 0;
      z-index: 2147483646;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    }

    .total-recall-toast {
      min-width: 280px;
      max-width: 420px;
      padding: 16px 22px;
      border-radius: 14px;
      background: rgba(17, 24, 39, 0.9);
      color: #fefefe;
      box-shadow: 0 30px 60px rgba(15, 23, 42, 0.35);
      font-size: 14px;
      line-height: 1.5;
      opacity: 0;
      transform: translateY(18px) scale(0.97);
      transition: opacity 0.25s ease, transform 0.3s ease;
      backdrop-filter: blur(8px);
    }

    .total-recall-toast.visible {
      opacity: 1;
      transform: translateY(0) scale(1);
    }

    .total-recall-toast.success {
      border: 1px solid rgba(22, 163, 74, 0.5);
      box-shadow: 0 20px 40px rgba(22, 163, 74, 0.35);
    }

    .total-recall-toast.error {
      border: 1px solid rgba(220, 38, 38, 0.6);
      background: rgba(120, 22, 22, 0.94);
      box-shadow: 0 20px 40px rgba(220, 38, 38, 0.35);
    }
  `;

  document.head.appendChild(style);
}

function getContainer(): HTMLElement | null {
  let container = document.getElementById(CONTAINER_ID);

  if (!container) {
    container = document.createElement('div');
    container.id = CONTAINER_ID;
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  return container;
}

function scheduleRemoval(node: HTMLElement) {
  setTimeout(() => {
    node.classList.remove('visible');
    const removeHandler = () => node.remove();
    node.addEventListener('transitionend', removeHandler, { once: true });
    setTimeout(removeHandler, 500);
  }, DISPLAY_DURATION_MS);
}

function showToast(message: string, variant: ToastVariant = 'success') {
  const render = () => {
    ensureStyles();
    const container = getContainer();
    if (!container) {
      return;
    }

    const toast = document.createElement('div');
    toast.className = `total-recall-toast ${variant}`;
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add('visible');
    });

    scheduleRemoval(toast);
  };

  if (document.body) {
    render();
  } else {
    window.addEventListener('DOMContentLoaded', render, { once: true });
  }
}

chrome.runtime.onMessage.addListener((message: ToastMessage) => {
  if (message?.type === MESSAGE_TYPES.TOAST && typeof message.payload?.text === 'string') {
    const text = message.payload.text.trim();
    if (text.length === 0) {
      return;
    }

    showToast(text, message.payload.variant);
  }
});
