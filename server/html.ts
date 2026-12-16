import 'server-only';
import sanitize from 'sanitize-html';

/**
 * HTML of a memory (notes, edited content, saved answers) is rendered with
 * dangerouslySetInnerHTML, so it is always cleaned: only formatting tags,
 * links and images over http(s), no scripts, styles or event handlers.
 */
const OPTIONS: sanitize.IOptions = {
  allowedTags: [
    'p', 'br', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'hr', 'pre',
    'ul', 'ol', 'li',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'strong', 'b', 'em', 'i', 'u', 's', 'code', 'mark', 'sub', 'sup',
    'a', 'img', 'div', 'span',
  ],
  // target / rel are always overwritten by transformTags below
  allowedAttributes: { a: ['href', 'title', 'target', 'rel'], img: ['src', 'alt', 'title'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowProtocolRelative: false,
  transformTags: {
    a: sanitize.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer nofollow' }),
  },
};

export function sanitizeContent(html: string): string {
  return sanitize(html, OPTIONS).trim();
}

/** Plain text of HTML — for search and chunks. Blocks stay on their own lines (the first line names a note) */
export function htmlToText(html: string): string {
  return sanitize(html.replace(/<\/(p|div|h\d|li|blockquote|tr|pre)>|<br\s*\/?>/gi, '$&\n'), { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Plain text (a quick note, extracted article / PDF text) as readable paragraphs */
export function textToHtml(text: string, limit = 50_000) {
  return text
    .slice(0, limit)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}