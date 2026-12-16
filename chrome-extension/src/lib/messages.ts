export const MESSAGE_TYPES = {
  TOAST: 'TOTAL_RECALL_TOAST',
  START_ARTICLE_SELECTION: 'TOTAL_RECALL_START_ARTICLE_SELECTION',
  STOP_ARTICLE_SELECTION: 'TOTAL_RECALL_STOP_ARTICLE_SELECTION',
  ARTICLE_SELECTED: 'TOTAL_RECALL_ARTICLE_SELECTED',
  ARTICLE_SELECTION_CANCELLED: 'TOTAL_RECALL_ARTICLE_SELECTION_CANCELLED',
} as const;

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastMessagePayload {
  text: string;
  variant?: ToastVariant;
}

export interface ToastMessage {
  type: typeof MESSAGE_TYPES.TOAST;
  payload: ToastMessagePayload;
}

export interface ArticleContent {
  html: string;
  text: string;
  title: string;
  imageCount: number;
}
