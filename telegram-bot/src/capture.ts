import type { MemoryInput } from './api';

/** The part of a Telegram message entity this needs */
export interface Entity {
  type: string;
  offset: number;
  length: number;
  url?: string;
}

/** Text around a single link up to this long becomes the link's note; longer — it's a note with links */
const NOTE_WITH_LINK_MAX = 300;
const URL_RE = /https?:\/\/[^\s<>"'«»]+/gi;

const isWebUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

/** Links in a message: Telegram's entities (offsets count UTF-16 units, like JS strings), or a plain search */
function linksIn(text: string, entities: Entity[] = []) {
  const found: { url: string; literal?: string }[] = [];
  for (const e of entities) {
    if (e.type === 'url') {
      const literal = text.slice(e.offset, e.offset + e.length);
      const url = /^https?:\/\//i.test(literal) ? literal : `https://${literal}`;
      if (isWebUrl(url)) found.push({ url, literal });
    } else if (e.type === 'text_link' && e.url && isWebUrl(e.url)) {
      found.push({ url: e.url });
    }
  }
  if (!entities.length) for (const m of text.matchAll(URL_RE)) found.push({ url: m[0].replace(/[.,;:!?)\]]+$/, ''), literal: m[0] });
  return found.filter((l, i) => found.findIndex((o) => o.url === l.url) === i);
}

/**
 * A text message: one link with a few words around it → a link with those words as the note;
 * anything else → a note (its links stay in the text).
 */
export function fromText(raw: string, entities?: Entity[]): MemoryInput {
  const text = raw.trim();
  const links = linksIn(raw, entities);
  if (links.length === 1) {
    const [{ url, literal }] = links;
    const rest = (literal ? raw.replace(literal, ' ') : raw).replace(/[ \t]+/g, ' ').trim();
    if (rest.length <= NOTE_WITH_LINK_MAX) return { kind: 'link', url, ...(rest && { note: rest }) };
  }
  return { kind: 'note', text };
}

/** Bots may download files up to 20 MB (Bot API getFile) */
export const MAX_DOWNLOAD = 20 * 1024 * 1024;

/** A file sent as a document: pictures are images, the rest are files */
export function documentKind(mime?: string): 'image' | 'file' {
  return mime && /^image\/(jpeg|png|webp|gif|heic|heif|avif)$/i.test(mime) ? 'image' : 'file';
}

/** "photo.jpg" for a photo (Telegram sends them as JPEG without a name) */
export function photoName(index: number) {
  return index ? `photo-${index + 1}.jpg` : 'photo.jpg';
}
