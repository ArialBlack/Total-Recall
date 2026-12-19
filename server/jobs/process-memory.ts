import 'server-only';
import path from 'node:path';
import type { Asset, Memory } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { FetchError, safeFetch } from '../fetch';
import { RETRY_LIMIT, enqueueAi } from '../queue';
import { assetKey, storage } from '../storage';
import { decodeHtml, parsePage, type ParsedPage } from '../extract/page';
import { describeXPage, emptyXPageError, isEmptyXPage, xLog, isXPlaceholderTitle, isXUrl, readXPost, xPageUrl, xStatusId } from '../extract/x';
import { extractText } from '../extract/files';
import { COVER_SIZE, THUMB_SIZE, inspectImage, resized, takenAt, toJpeg } from '../extract/images';

/**
 * Processing of a new (or retried) memory: read what was saved and fill the memory in.
 * - link / product: fetch the page → title, description, site, text, price; the og:image is
 *   downloaded and kept as our own cover (external image URLs go stale);
 * - image: dimensions, EXIF date, a web copy of HEIC / TIFF, previews;
 * - file: text of PDF / DOCX / TXT for search.
 * Ends with status ready, or failed + a message the user sees. A ready memory goes on to
 * AI enrichment and the search index (ai-memory.ts).
 */

/** A failure retrying won't fix: shown to the user as is */
export class JobError extends Error {}

type Row = Memory & { assets: Asset[] };

export async function processMemory(memoryId: string, attempt = 0): Promise<void> {
  const m = await prisma.memory.findUnique({ where: { id: memoryId }, include: { assets: { orderBy: { position: 'asc' } } } });
  if (!m) return; // deleted meanwhile
  // One line per step, with the memory's id: `docker logs … | grep <id>` tells its story
  const started = Date.now();
  const tries = `try ${attempt + 1} of ${RETRY_LIMIT + 1}`;
  console.log(`[process] ${m.id} start ${m.kind}${m.url ? ` ${shortUrl(m.url)}` : ''}${m.assets.length ? `, ${m.assets.length} files` : ''} (${tries})`);
  try {
    if ((m.kind === 'link' || m.kind === 'product') && m.url) await processLink(m);
    if (m.assets.some((a) => a.kind === 'image')) await processImages(m);
    if (m.kind === 'file') await processFile(m);
    await prisma.memory.updateMany({ where: { id: m.id }, data: { status: 'ready', error: null } });
    console.log(`[process] ${m.id} ready in ${Date.now() - started} ms, on to AI`);
    await enqueueAi(m.id);
  } catch (e) {
    const permanent = e instanceof JobError || (e instanceof FetchError && e.permanent);
    const why = e instanceof Error ? e.message : String(e);
    if (!permanent && attempt < RETRY_LIMIT) {
      // pg-boss tries again later (15 s, then 30 s)
      console.warn(`[process] ${m.id} will try again (${tries}): ${why}`);
      throw e;
    }
    if (permanent || e instanceof FetchError) console.warn(`[process] ${m.id} failed (${tries}): ${why}`);
    else console.error(`[process] ${m.id} failed (${tries})`, e);
    const message = e instanceof JobError || e instanceof FetchError ? e.message : 'Something went wrong while processing';
    await prisma.memory.updateMany({ where: { id: m.id }, data: { status: 'failed', error: message } });
  }
}

/** "x.com/user/status/123…" for the log: host and path, no query, not too long */
function shortUrl(url: string) {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, '') + u.pathname).slice(0, 100);
  } catch {
    return url.slice(0, 100);
  }
}

/* ───────────── Links and products ───────────── */

function fileNameOf(url: string) {
  const name = path.basename(new URL(url).pathname);
  try {
    return decodeURIComponent(name).slice(0, 500) || undefined;
  } catch {
    return name.slice(0, 500) || undefined;
  }
}

async function processLink(m: Row) {
  // The client sent the page itself (the extension): the download only adds a cover and the
  // site, and a page the server can't reach (a login, X) isn't a failure
  const own = m.kind === 'link' && !!m.contentHtml;
  const onX = isXUrl(m.url!);
  // An earlier empty page of X left "X" for a title: the post's own title replaces it
  const untitled = !m.title || (onX && isXPlaceholderTitle(m.title));

  // A post on X: its embed data first (server/extract/x.ts)
  const statusId = m.kind === 'link' ? xStatusId(m.url!) : undefined;
  const x = statusId ? await readXPost(statusId, m.url!, m.id) : undefined;
  if (x?.post) return savePage(m, x.post, { own, untitled });

  let res: Awaited<ReturnType<typeof safeFetch>>;
  const fetchStarted = Date.now();
  try {
    res = await safeFetch(statusId ? xPageUrl(m.url!) : m.url!);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (statusId) xLog(m.id, statusId, `page: ${why}`);
    if (!own) throw statusId && e instanceof FetchError && !e.permanent ? emptyXPageError(x?.reason, why) : e;
    console.warn(`[process] ${m.id} own content, page not downloaded: ${why}`);
    return;
  }
  if (!statusId) {
    console.log(`[process] ${m.id} page: HTTP ${res.status}, ${res.contentType.split(';')[0] || 'no type'}, ${Math.round(res.body.length / 1024)} KB (${Date.now() - fetchStarted} ms)`);
  }
  const type = res.contentType.toLowerCase();
  const data: Parameters<typeof prisma.memory.update>[0]['data'] = {};
  let imageUrl: string | undefined;

  if (type.startsWith('image/')) {
    // A link straight to a picture: it becomes the cover
    imageUrl = res.url;
    if (!m.title) data.title = fileNameOf(res.url);
  } else if (type.includes('application/pdf')) {
    if (!own) data.contentText = (await extractText('page.pdf', res.body)) || null;
    if (!m.title) data.title = fileNameOf(res.url);
  } else {
    const page = parsePage(decodeHtml(res.body, res.contentType), res.url);
    if (statusId) xLog(m.id, statusId, `page: ${describeXPage(res, page)} (${Date.now() - fetchStarted} ms)`);
    if (onX && isEmptyXPage(page)) {
      if (own) return;
      // Not a success: the queue tries again a little later
      throw emptyXPageError(x?.reason);
    }
    return savePage(m, page, { own, untitled });
  }
  await prisma.memory.update({ where: { id: m.id }, data });
  if (imageUrl && !m.assets.some((a) => a.kind === 'cover')) {
    await saveCover(m, imageUrl).catch((e) => console.warn('[process] cover', m.id, e instanceof Error ? e.message : e));
  }
}

/** What a page (or a post on X) tells → the memory; its picture becomes our own cover */
async function savePage(m: Row, page: ParsedPage, { own, untitled }: { own: boolean; untitled: boolean }) {
  const data: Parameters<typeof prisma.memory.update>[0]['data'] = {};
  if (untitled && page.title) data.title = page.title.slice(0, 500);
  data.excerpt = page.description?.slice(0, 1000) ?? null;
  data.siteName = page.siteName ?? null;
  if (!own) data.contentText = page.text ?? null;
  data.coverUrl = page.image ?? null;
  const imageUrl = page.image;
  if (m.kind === 'product') {
    const p = page.product;
    // The user's own price / store win
    if (m.price === null && p?.price !== undefined) data.price = p.price;
    if (m.currency === null && p?.currency && /^[A-Z]{3}$/.test(p.currency)) data.currency = p.currency;
    // Not recognized — the site's domain ("ozon.ru"), as the cards show it
    if (m.store === null) data.store = p?.store ?? page.siteName ?? (new URL(page.url).hostname.replace(/^www\./, '') || null);
    if (!m.title && p?.name) data.title = p.name.slice(0, 500);
  }
  await prisma.memory.update({ where: { id: m.id }, data });

  // Our own copy of the cover, unless the memory already has one (uploaded or from a previous run)
  if (imageUrl && !m.assets.some((a) => a.kind === 'cover')) {
    await saveCover(m, imageUrl).catch((e) => console.warn('[process] cover', m.id, e instanceof Error ? e.message : e));
  }
}

async function saveCover(m: Row, imageUrl: string) {
  const img = await safeFetch(imageUrl, { accept: 'image/avif,image/webp,image/*;q=0.8', maxBytes: 15 * 1024 * 1024 });
  if (!(await inspectImage(img.body))) return;
  const { data, width, height } = await resized(img.body, COVER_SIZE);
  const key = assetKey(m, 'webp');
  await storage.write(key, data);
  await prisma.asset.create({
    data: { memoryId: m.id, userId: m.userId, kind: 'cover', path: key, mime: 'image/webp', size: data.length, width, height },
  });
}

/* ───────────── Photos ───────────── */

async function processImages(m: Row) {
  let captured: Date | null = null;
  for (const a of m.assets.filter((x) => x.kind === 'image')) {
    let buf = await storage.readBuffer(a.path);
    if (!buf) throw new JobError('The photo file is missing');
    const info = await inspectImage(buf);
    if (!info) throw new JobError(`${a.fileName ?? 'The file'} isn’t a photo we can read`);
    captured ??= await takenAt(buf);

    const update: Partial<Asset> = { width: info.width, height: info.height, mime: info.mime, size: buf.length };
    if (!info.web) {
      // HEIC / TIFF: browsers can't show them — keep a JPEG instead
      try {
        buf = await toJpeg(buf);
      } catch {
        throw new JobError('HEIC photos aren’t supported yet — please save them as JPEG');
      }
      const key = assetKey(m, 'jpg');
      await storage.write(key, buf);
      await storage.remove(a.path);
      Object.assign(update, { path: key, mime: 'image/jpeg', size: buf.length });
    }
    const thumb = await resized(buf, THUMB_SIZE);
    const thumbKey = assetKey(m, 'webp');
    await storage.write(thumbKey, thumb.data);
    if (a.thumbPath) await storage.remove(a.thumbPath);
    await prisma.asset.update({ where: { id: a.id }, data: { ...update, thumbPath: thumbKey } });
  }
  if (captured && !m.capturedAt) await prisma.memory.update({ where: { id: m.id }, data: { capturedAt: captured } });
}

/* ───────────── Documents ───────────── */

async function processFile(m: Row) {
  const file = m.assets.find((a) => a.kind === 'file');
  if (!file) throw new JobError('The file is missing');
  const buf = await storage.readBuffer(file.path);
  if (!buf) throw new JobError('The file is missing');
  let text: string | null;
  try {
    text = await extractText(file.fileName ?? 'file', buf);
  } catch (e) {
    console.warn('[process] extract', m.id, e);
    throw new JobError('Couldn’t read the text of this file');
  }
  // Other formats are kept as files, without text
  await prisma.memory.update({ where: { id: m.id }, data: { contentText: text || null } });
}
