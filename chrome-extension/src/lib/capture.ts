/**
 * What the extension saves and the body it sends to POST /api/v1/memories.
 * No chrome.* here: the e2e tests send exactly these bodies.
 */

export type Capture =
  /** A page or a link; `content` — the page as the browser shows it (a selected article, an X thread) */
  | { kind: 'link'; url: string; title?: string; note?: string; content?: string }
  /** Selected text on a page */
  | { kind: 'quote'; text: string; pageUrl: string; title?: string }
  /** A picture on a page (the file is downloaded by the extension and sent next to `data`) */
  | { kind: 'image'; pageUrl: string; title?: string };

const clean = (s?: string) => s?.trim() || undefined;

/** Only http(s) pages can be saved (not chrome://, file://, the extension's own pages) */
export function isSavableUrl(url?: string) {
  return !!url && /^https?:\/\//i.test(url);
}

/** The `data` of the request: the API's NewMemory */
export function captureData(c: Capture): Record<string, unknown> {
  const data: Record<string, unknown> = (() => {
    switch (c.kind) {
      case 'link':
        return { kind: 'link', url: c.url, title: clean(c.title), note: clean(c.note), content: clean(c.content) };
      case 'quote':
        return { kind: 'note', text: c.text, url: c.pageUrl, title: clean(c.title) ?? 'Quote' };
      case 'image':
        // The title comes from the AI description; the page is the memory's source
        return { kind: 'image', url: c.pageUrl };
    }
  })();
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
}

/** A file name for a downloaded picture */
export function imageFileName(imageUrl: string, contentType?: string | null) {
  try {
    const last = new URL(imageUrl).pathname.split('/').pop();
    if (last && /\.[a-z0-9]{2,5}$/i.test(last)) return decodeURIComponent(last);
  } catch {
    // data: URLs and the like — a made-up name
  }
  const ext = contentType?.match(/image\/(png|jpe?g|gif|webp|avif|heic)/)?.[1]?.replace('jpeg', 'jpg') ?? 'jpg';
  return `image-${Date.now()}.${ext}`;
}
