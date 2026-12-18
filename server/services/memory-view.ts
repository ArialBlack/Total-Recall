import 'server-only';
import type { Prisma } from '@prisma/client';
import type { ChatMessage, Memory as MemoryView, MemoryImage } from '@/ui/types';
import { sanitizeContent, textToHtml } from '../html';
import { isXPlaceholderTitle, xTitleFromUrl } from '../extract/x';

/**
 * The one place where a database memory becomes the `Memory` view model from ui/types.ts.
 */
export const memoryInclude = {
  assets: {
    orderBy: [{ kind: 'asc' }, { position: 'asc' }],
    select: { id: true, kind: true, mime: true, size: true, width: true, height: true, fileName: true, caption: true },
  },
  tags: { orderBy: { createdAt: 'asc' }, select: { status: true, tag: { select: { name: true } } } },
  collections: { select: { collectionId: true } },
  contacts: { select: { contactId: true } },
  answer: { include: { sources: { orderBy: { position: 'asc' } } } },
} satisfies Prisma.MemoryInclude;

export type MemoryRow = Prisma.MemoryGetPayload<{ include: typeof memoryInclude }>;

export const assetUrl = (id: string) => `/api/v1/assets/${id}`;
/** Preview (≤1200 px WebP) — for cards and the cover on the memory page */
export const thumbUrl = (id: string) => `/api/v1/assets/${id}?thumb`;

function domainOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function truncate(s: string, n: number) {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
}

/** "312 KB" · "2.4 MB" */
export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}


/** Deadline as the UI wants it: "2026-12-20" or "2026-12-20T18:30" */
function dueOf(m: Pick<MemoryRow, 'todoDue' | 'todoDueTime'>) {
  if (!m.todoDue) return undefined;
  const day = m.todoDue.toISOString().slice(0, 10);
  return m.todoDueTime ? `${day}T${m.todoDueTime}` : day;
}

/** What the user sees as the title: their own, else the file name, the first line, the domain */
export function titleOf(m: Pick<MemoryRow, 'title' | 'kind' | 'contentText' | 'url'> & { assets: { fileName: string | null }[] }) {
  // A post on X saved from X's empty page has "X" for a title: the author from the link says more
  const fromX = m.url && isXPlaceholderTitle(m.title) ? xTitleFromUrl(m.url) : undefined;
  if (fromX) return fromX;
  if (m.title.trim()) return m.title.trim();
  // A document's text was extracted, not written by the user: its file name is what they recognize
  const file = m.assets.find((a) => a.fileName);
  if (m.kind === 'file' && file?.fileName) return file.fileName;
  const firstLine = (m.contentText ?? '').trim().split('\n')[0];
  if (firstLine) return truncate(firstLine, 80);
  if (file?.fileName) return file.fileName;
  if (m.url) return domainOf(m.url);
  return 'Untitled';
}

/**
 * @param withContent full HTML content — only for the memory page (lists don't need it)
 */
export function toMemoryView(m: MemoryRow, { withContent = false } = {}): MemoryView {
  const images: MemoryImage[] = m.assets
    .filter((a) => a.kind === 'image')
    .map((a) => ({
      // Lists get previews; the memory page — the original photos
      src: withContent ? assetUrl(a.id) : thumbUrl(a.id),
      aspect: a.width && a.height ? a.width / a.height : undefined,
      caption: a.caption ?? undefined,
    }));
  const cover = m.assets.find((a) => a.kind === 'cover');
  const file = m.assets.find((a) => a.kind === 'file');

  let image: string | undefined;
  let imageAspect: number | undefined;
  const firstImage = m.assets.find((a) => a.kind === 'image');
  if (cover) {
    image = thumbUrl(cover.id);
    imageAspect = cover.width && cover.height ? cover.width / cover.height : undefined;
  } else if (firstImage) {
    image = thumbUrl(firstImage.id);
    imageAspect = images[0].aspect;
  } else if (m.coverUrl) {
    image = m.coverUrl;
  }

  const text = m.contentText?.trim();
  const own = m.kind === 'note' || m.kind === 'answer';
  // A note shows its own words; elsewhere the page's description, then the AI summary, then the text
  const excerpt = own
    ? (text ? truncate(text, 280) : undefined) || m.summary?.trim() || undefined
    : m.excerpt?.trim() || m.summary?.trim() || (text ? truncate(text, 280) : undefined);
  const hasProduct = m.kind === 'product' || m.price !== null || m.store !== null;

  const view: MemoryView = {
    id: m.id,
    kind: m.kind,
    title: titleOf(m),
    excerpt,
    summary: m.summary ?? undefined,
    url: m.url ?? undefined,
    image,
    imageAspect,
    images: images.length > 1 || (withContent && images.length) ? images : undefined,
    fileName: file?.fileName ?? undefined,
    fileUrl: file ? assetUrl(file.id) : undefined,
    fileSize: file?.size ? formatBytes(file.size) : undefined,
    createdAt: m.createdAt.toISOString(),
    category: m.category ?? undefined,
    suggestedCategory: m.suggestedCategory ?? undefined,
    tags: m.tags.filter((t) => t.status === 'accepted').map((t) => t.tag.name),
    suggestedTags: m.tags.filter((t) => t.status === 'suggested').map((t) => t.tag.name),
    collectionIds: m.collections.map((c) => c.collectionId),
    note: m.note ?? undefined,
    status: m.status,
    error: m.status === 'failed' ? (m.error ?? undefined) : undefined,
    favorite: m.favorite,
    source: m.source ?? undefined,
    todo: m.todoVerb
      ? {
          verb: m.todoVerb,
          done: m.todoDone,
          due: dueOf(m),
          doneAt: m.todoDoneAt?.toISOString(),
        }
      : undefined,
    forContactIds: m.contacts.length ? m.contacts.map((c) => c.contactId) : undefined,
    product: hasProduct
      ? {
          price: m.price !== null ? Number(m.price) : undefined,
          currency: m.currency ?? undefined,
          store: m.store ?? undefined,
          quantity: m.quantity ?? undefined,
        }
      : undefined,
    answer: m.answer
      ? {
          question: m.answer.question,
          fromMemory: sanitizeContent(m.answer.fromMemoryHtml),
          beyond: m.answer.beyondHtml ? sanitizeContent(m.answer.beyondHtml) : undefined,
          // A source memory that was deleted since has nothing to point to
          sources: m.answer.sources
            .filter((s) => s.memoryId || s.url)
            .map((s) => ({ title: s.title, url: s.url ?? undefined, memoryId: s.memoryId ?? undefined })),
        }
      : undefined,
  };

  if (withContent) {
    const html = m.contentHtml ? sanitizeContent(m.contentHtml) : text ? textToHtml(text) : '';
    view.content = html || undefined;
  }
  return view;
}

export function toChatMessage(m: {
  id: string;
  role: string;
  content: string;
  sources: Prisma.JsonValue;
  savedAnswerId?: string | null;
}): ChatMessage {
  const sources = Array.isArray(m.sources)
    ? (m.sources as { title?: unknown; url?: unknown; memoryId?: unknown }[])
        .filter((s) => s && typeof s.title === 'string')
        .map((s) => ({
          title: s.title as string,
          url: typeof s.url === 'string' ? s.url : undefined,
          memoryId: typeof s.memoryId === 'string' ? s.memoryId : undefined,
        }))
    : undefined;
  return {
    id: m.id,
    role: m.role === 'user' ? 'user' : 'assistant',
    content: m.content,
    sources,
    savedAnswerId: m.savedAnswerId ?? undefined,
  };
}
