/**
 * Cutting a memory's text into chunks for embeddings.
 * Sizes are in characters (≈4 per token for English, a bit less for Russian): exact token counts
 * don't matter here, and a tokenizer would be one more heavy dependency.
 * Each chunk starts with the memory's title, so that a chunk from the middle of an article still
 * says what it is about.
 */

export const CHUNK_CHARS = 1600;
export const OVERLAP_CHARS = 250;
export const MAX_CHUNKS = 200;

export interface TextChunk {
  position: number;
  content: string;
  tokenCount: number;
}

export const approxTokens = (s: string) => Math.ceil(s.length / 4);

/** pgvector's text form of a vector, for `${toVector(v)}::vector` */
export const toVector = (v: number[]) => `[${v.map((x) => (Number.isFinite(x) ? x : 0)).join(',')}]`;

/** Sentences and lines: the natural places to cut */
function pieces(text: string): string[] {
  return text
    .split(/(?<=[.!?…。])\s+|\n+/)
    .map((s) => s.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
}

/** A sentence longer than a chunk is cut by words, then hard by characters */
function split(piece: string, max: number): string[] {
  if (piece.length <= max) return [piece];
  const out: string[] = [];
  let cur = '';
  for (const word of piece.split(' ')) {
    for (let w = word; w; w = w.slice(max)) {
      const part = w.slice(0, max);
      if (cur && cur.length + 1 + part.length > max) {
        out.push(cur);
        cur = '';
      }
      cur = cur ? `${cur} ${part}` : part;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function chunkText(text: string, title = '', { size = CHUNK_CHARS, overlap = OVERLAP_CHARS, max = MAX_CHUNKS } = {}): TextChunk[] {
  const head = title.trim() ? `${title.trim().slice(0, 200)}\n` : '';
  const room = Math.max(200, size - head.length);
  const parts = pieces(text).flatMap((p) => split(p, room));
  const bodies: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const p of parts) {
    if (cur.length && len + 1 + p.length > room) {
      bodies.push(cur.join(' '));
      if (bodies.length >= max) break;
      // The next chunk starts with the tail of this one
      const tail: string[] = [];
      let t = 0;
      for (let i = cur.length - 1; i >= 0 && t + cur[i].length <= overlap; i--) {
        tail.unshift(cur[i]);
        t += cur[i].length + 1;
      }
      const fits = t + p.length <= room;
      cur = fits ? tail : [];
      len = fits ? Math.max(0, t - 1) : 0;
    }
    cur.push(p);
    len += (cur.length > 1 ? 1 : 0) + p.length;
  }
  if (cur.length && bodies.length < max) bodies.push(cur.join(' '));
  return bodies.map((b, position) => {
    const content = head + b;
    return { position, content, tokenCount: approxTokens(content) };
  });
}
