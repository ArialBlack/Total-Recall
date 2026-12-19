import 'server-only';
import path from 'node:path';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import type { LinkPreview, Memory } from '@/ui/types';
import { FetchError, parseHttpUrl, safeFetch } from '../fetch';
import { htmlToText, sanitizeContent, textToHtml } from '../html';
import { HttpError, badRequest, notFound, type Upload } from '../http';
import { enqueueAi, enqueueProcessing } from '../queue';
import { assetKey, storage } from '../storage';
import { decodeHtml, parsePage } from '../extract/page';
import { readXPost, xStatusId } from '../extract/x';
import { DOCUMENT_MIME, documentType } from '../extract/files';
import { COVER_SIZE, THUMB_SIZE, inspectImage, resized } from '../extract/images';
import { assertOwned, cleanTags, due, getMemory, id, parseDue, productSchema, touchCollections, upsertTags, verbs } from './memories';

/**
 * Creating memories (the "New memory" dialog, quick capture; later the extension and the bot),
 * re-processing and covers. Files are written first, then the rows; processing runs in the queue.
 */

export const LIMITS = {
  imageBytes: 20 * 1024 * 1024,
  images: 20,
  fileBytes: 50 * 1024 * 1024,
} as const;

export const createSchema = z
  .object({
    kind: z.enum(['note', 'link', 'image', 'file', 'product']),
    title: z.string().max(500).optional(),
    /** Note body as HTML (sanitized); for a link — the page as the client saw it … */
    content: z.string().max(2_000_000).optional(),
    /** … or as plain text */
    text: z.string().max(200_000).optional(),
    url: z.string().trim().max(4000).optional(),
    note: z.string().max(10_000).optional(),
    collectionIds: z.array(id).max(50).optional(),
    tags: z.array(z.string().max(60)).max(50).optional(),
    todo: z.object({ verb: z.enum(verbs), due: due.optional() }).optional(),
    forContactIds: z.array(id).max(50).optional(),
    product: productSchema.optional(),
  })
  .strict();

export type CreateInput = z.input<typeof createSchema>;

/** The name without folders, control characters or absurd length */
function cleanFileName(name: string) {
  const base = path.basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (base || 'file').slice(0, 200);
}

function extOf(name: string) {
  const ext = path.extname(name).slice(1).toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'bin';
}

function httpUrl(raw: string) {
  try {
    return parseHttpUrl(raw).toString();
  } catch (e) {
    throw badRequest(e instanceof Error ? e.message : 'Not a valid URL');
  }
}

interface PreparedFile {
  kind: 'image' | 'file';
  name: string;
  ext: string;
  mime: string;
  data: Buffer;
  width?: number;
  height?: number;
}

async function prepareFiles(kind: CreateInput['kind'], files: Upload[]): Promise<PreparedFile[]> {
  if (kind === 'image' || kind === 'product') {
    if (kind === 'image' && !files.length) throw badRequest('Add at least one photo');
    if (files.length > LIMITS.images) throw badRequest(`Up to ${LIMITS.images} photos at a time`);
    return Promise.all(
      files.map(async (f) => {
        const name = cleanFileName(f.name);
        if (f.data.length > LIMITS.imageBytes) throw new HttpError(413, `${name} is larger than 20 MB`);
        const info = await inspectImage(f.data);
        if (!info) throw badRequest(`${name} isn’t a photo (JPG, PNG, HEIC, WebP, GIF, AVIF)`);
        const ext = info.format === 'jpeg' ? 'jpg' : info.format === 'heif' ? 'heic' : info.format;
        return { kind: 'image' as const, name, ext, mime: info.mime, data: f.data, width: info.width, height: info.height };
      }),
    );
  }
  if (kind === 'file') {
    if (files.length !== 1) throw badRequest('Add one file');
    const f = files[0];
    const name = cleanFileName(f.name);
    if (f.data.length > LIMITS.fileBytes) throw new HttpError(413, `${name} is larger than 50 MB`);
    if (!f.data.length) throw badRequest(`${name} is empty`);
    const type = documentType(name, f.data);
    return [{ kind: 'file', name, ext: extOf(name), mime: type ? DOCUMENT_MIME[type] : 'application/octet-stream', data: f.data }];
  }
  if (files.length) throw badRequest(`A ${kind} has no files`);
  return [];
}

/** Where a memory came from: the web app, an API token (the extension, scripts), the Android app, the Telegram bot */
export type CaptureSource = 'web' | 'extension' | 'android' | 'telegram';

export async function createMemory(userId: string, input: unknown, files: Upload[] = [], source: CaptureSource = 'web'): Promise<Memory> {
  const d = createSchema.parse(input);
  const url = d.url ? httpUrl(d.url) : undefined;
  const title = d.title?.trim() || '';

  let contentHtml: string | null = null;
  const body = () => (d.content !== undefined ? sanitizeContent(d.content) : d.text?.trim() ? textToHtml(d.text.trim(), 200_000) : '');
  if (d.kind === 'note') {
    contentHtml = body();
    if (!title && !htmlToText(contentHtml)) throw badRequest('Write something first');
  } else if (d.kind === 'link' && (d.content || d.text)) {
    // The page as the client saw it (a selected article, an X thread, a page behind a login):
    // it wins over what the server can download, which then only adds the cover and the site
    contentHtml = body();
    if (!htmlToText(contentHtml)) contentHtml = null;
  } else if (d.content || d.text) {
    throw badRequest(`A ${d.kind} has no text body`);
  }
  if (d.kind === 'link' && !url) throw badRequest('Add a link');
  if (d.kind === 'product' && !url && !files.length) throw badRequest('Add a product link or a photo');

  const prepared = await prepareFiles(d.kind, files);
  const ready = d.kind === 'note';
  const p = d.product;

  const memory = await prisma.$transaction(async (tx) => {
    await assertOwned(tx, 'collection', userId, d.collectionIds ?? []);
    await assertOwned(tx, 'contact', userId, d.forContactIds ?? []);
    const m = await tx.memory.create({
      data: {
        userId,
        kind: d.kind,
        status: ready ? 'ready' : 'processing',
        source,
        title,
        url: url ?? null,
        contentHtml: contentHtml || null,
        contentText: contentHtml ? htmlToText(contentHtml) || null : null,
        note: d.note?.trim() || null,
        ...(d.todo ? { todoVerb: d.todo.verb, ...parseDue(d.todo.due) } : {}),
        ...(p
          ? { price: p.price ?? null, currency: p.currency?.toUpperCase() ?? null, store: p.store?.trim() || null, quantity: p.quantity ?? null }
          : {}),
      },
    });
    const tags = await upsertTags(tx, userId, cleanTags(d.tags ?? []));
    if (tags.length) await tx.memoryTag.createMany({ data: tags.map((t) => ({ memoryId: m.id, tagId: t.id, status: 'accepted' as const })) });
    const cols = [...new Set(d.collectionIds ?? [])];
    if (cols.length) {
      await tx.memoryCollection.createMany({ data: cols.map((collectionId) => ({ memoryId: m.id, collectionId })) });
      await touchCollections(tx, cols);
    }
    const people = [...new Set(d.forContactIds ?? [])];
    if (people.length) await tx.memoryContact.createMany({ data: people.map((contactId) => ({ memoryId: m.id, contactId })) });
    return m;
  });

  // Files after the row (their keys contain the memory id); on failure nothing is left behind
  const written: string[] = [];
  try {
    for (const [position, f] of prepared.entries()) {
      const key = assetKey(memory, f.ext);
      await storage.write(key, f.data);
      written.push(key);
      await prisma.asset.create({
        data: {
          memoryId: memory.id,
          userId,
          kind: f.kind,
          position,
          path: key,
          mime: f.mime,
          size: f.data.length,
          width: f.width,
          height: f.height,
          fileName: f.name,
        },
      });
    }
  } catch (e) {
    await prisma.memory.delete({ where: { id: memory.id } }).catch(() => undefined);
    await Promise.all(written.map((k) => storage.remove(k).catch(() => undefined)));
    throw e;
  }

  console.log(`[capture] ${memory.id} new ${memory.kind} from ${source}${files.length ? `, ${files.length} files` : ''}${ready ? ', straight to AI' : ''}`);
  // A note is ready at once and goes straight to AI; the rest get there after processing
  if (ready) await enqueueAi(memory.id);
  else await queue(memory.id);
  return (await getMemory(userId, memory.id))!;
}

/** Hands the memory to the processing queue; if the queue is down the memory shows Retry */
async function queue(memoryId: string) {
  try {
    await enqueueProcessing(memoryId);
  } catch (e) {
    console.error('[capture] queue', e);
    await prisma.memory.update({ where: { id: memoryId }, data: { status: 'failed', error: 'Couldn’t start processing — try again' } });
  }
}

/** Retry (failed) or reindex: read the source again, then AI and the index from scratch */
export async function reprocessMemory(userId: string, memoryId: string): Promise<Memory> {
  const m = await prisma.memory.findFirst({ where: { id: memoryId, userId }, select: { id: true, kind: true } });
  if (!m) throw notFound('Memory not found');
  // Notes and answers have no source to read: only AI runs again
  const nothingToRead = m.kind === 'note' || m.kind === 'answer';
  await prisma.$transaction([
    prisma.memory.update({
      where: { id: m.id },
      data: { status: nothingToRead ? 'ready' : 'processing', error: null, aiHash: null, indexHash: null },
    }),
    // Photos are described again
    prisma.asset.updateMany({ where: { memoryId: m.id, kind: 'image' }, data: { caption: null } }),
  ]);
  console.log(`[capture] ${m.id} retry / reindex of ${m.kind}`);
  if (nothingToRead) await enqueueAi(m.id);
  else await queue(m.id);
  return (await getMemory(userId, m.id))!;
}

/** A new cover from an uploaded picture (WebP ≤1600 px); the previous cover file is removed */
export async function setCover(userId: string, memoryId: string, file: Upload): Promise<Memory> {
  const m = await prisma.memory.findFirst({ where: { id: memoryId, userId }, select: { id: true, userId: true } });
  if (!m) throw notFound('Memory not found');
  if (file.data.length > LIMITS.imageBytes) throw new HttpError(413, 'The picture is larger than 20 MB');
  if (!(await inspectImage(file.data))) throw badRequest('That isn’t a picture (JPG, PNG, HEIC, WebP, GIF, AVIF)');
  let cover: Awaited<ReturnType<typeof resized>>;
  try {
    cover = await resized(file.data, COVER_SIZE);
  } catch {
    throw badRequest('Couldn’t read this picture — try JPG or PNG');
  }
  const key = assetKey(m, 'webp');
  await storage.write(key, cover.data);
  const old = await prisma.$transaction(async (tx) => {
    const prev = await tx.asset.findMany({ where: { memoryId: m.id, kind: 'cover' }, select: { path: true, thumbPath: true } });
    await tx.asset.deleteMany({ where: { memoryId: m.id, kind: 'cover' } });
    await tx.asset.create({
      data: { memoryId: m.id, userId, kind: 'cover', path: key, mime: 'image/webp', size: cover.data.length, width: cover.width, height: cover.height },
    });
    return prev.flatMap((a) => [a.path, a.thumbPath]).filter((p): p is string => !!p);
  });
  await Promise.all(old.map((p) => storage.remove(p).catch(() => undefined)));
  return (await getMemory(userId, m.id))!;
}

/** What a link will look like before saving (title, picture, site, product price) */
export async function previewLink(raw: string): Promise<LinkPreview> {
  const url = httpUrl(raw);
  // A post on X: its embed data (the page itself mostly says just "X")
  const statusId = xStatusId(url);
  const tweet = statusId ? (await readXPost(statusId, url, 'preview', 8000)).post : undefined;
  if (tweet) return { url, title: tweet.title, description: tweet.description, siteName: tweet.siteName, image: tweet.image };
  try {
    const res = await safeFetch(url, { timeoutMs: 8000, maxBytes: 3 * 1024 * 1024 });
    if (res.contentType.startsWith('image/')) return { url: res.url, image: res.url, siteName: new URL(res.url).hostname.replace(/^www\./, '') };
    const page = parsePage(decodeHtml(res.body, res.contentType), res.url);
    return {
      url: page.url,
      title: page.product?.name ?? page.title,
      description: page.description,
      siteName: page.siteName,
      image: page.image,
      product: page.product && { price: page.product.price, currency: page.product.currency, store: page.product.store ?? page.siteName },
    };
  } catch (e) {
    if (e instanceof FetchError) throw badRequest(e.message);
    throw e;
  }
}

/**
 * Preview of a picture asset (made on first request for files saved before previews existed).
 * null — keep serving the original.
 */
export async function ensureThumb(a: { id: string; memoryId: string; userId: string; path: string; thumbPath: string | null }) {
  if (a.thumbPath) return a.thumbPath;
  const buf = await storage.readBuffer(a.path);
  if (!buf) return null;
  try {
    const thumb = await resized(buf, THUMB_SIZE);
    const key = assetKey({ userId: a.userId, id: a.memoryId }, 'webp');
    await storage.write(key, thumb.data);
    await prisma.asset.update({ where: { id: a.id }, data: { thumbPath: key } });
    return key;
  } catch (e) {
    console.warn('[thumb]', a.id, e instanceof Error ? e.message : e);
    return null;
  }
}
