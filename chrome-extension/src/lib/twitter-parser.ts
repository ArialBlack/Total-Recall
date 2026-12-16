/**
 * X / Twitter threads: the server can't download X (a login wall), so the extension reads
 * the thread from the open page and sends it as the link's content.
 */

const X_HOSTS = new Set(['twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'x.com', 'www.x.com', 'mobile.x.com']);

/** A link to a post on X / Twitter (…/status/<id>) */
export function isTwitterUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return X_HOSTS.has(u.hostname.toLowerCase()) && /\/status\/\d+/.test(u.pathname);
  } catch {
    return false;
  }
}

export interface ParsedThread {
  title: string;
  /** Plain HTML (paragraphs, links, pictures) — the server sanitizes it again */
  htmlContent: string;
  /** Posts read from the page */
  count: number;
}

/**
 * Runs IN THE PAGE via chrome.scripting.executeScript({ func }): only this function's body is
 * sent there, so it must not call anything outside itself.
 */
export function parseTwitterThread(url: string): ParsedThread | null {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const id = /\/status\/(\d+)/.exec(url)?.[1];
  if (!id) return null;

  const posts = Array.from(document.querySelectorAll('article[data-testid="tweet"]')).map((article) => {
    const handle = article.querySelector('[data-testid="User-Name"] a[role="link"][href^="/"]')?.getAttribute('href')?.slice(1) ?? '';
    const text = (article.querySelector('[data-testid="tweetText"]') as HTMLElement | null)?.innerText?.trim() ?? '';
    const time = article.querySelector('time')?.getAttribute('datetime') ?? undefined;
    const images = Array.from(article.querySelectorAll('[data-testid="tweetPhoto"] img'))
      .map((img) => (img as HTMLImageElement).src)
      .filter((src) => src && !src.includes('profile_images'))
      .map((src) => `${src.split('?')[0]}?name=large`);
    return { handle, text, time, images };
  });
  const main = posts[0];
  if (!main || (!main.text && !main.images.length)) return null;

  const html = posts
    .filter((p) => p.text || p.images.length)
    .map((p) => {
      const when = p.time ? ` · <time datetime="${escape(p.time)}">${escape(new Date(p.time).toLocaleString('en-US'))}</time>` : '';
      const head = `<p><strong>@${escape(p.handle || 'unknown')}</strong>${when}</p>`;
      const body = p.text ? `<p>${escape(p.text).replace(/\n/g, '<br>')}</p>` : '';
      const pics = p.images.map((src) => `<p><img src="${escape(src)}" alt=""></p>`).join('');
      return head + body + pics;
    })
    .join('<hr>');

  const first = main.text.replace(/\s+/g, ' ');
  const title = `@${main.handle || 'unknown'}: ${first.length > 80 ? `${first.slice(0, 80)}…` : first || 'a post with pictures'}`;
  return { title, htmlContent: html, count: posts.length };
}
