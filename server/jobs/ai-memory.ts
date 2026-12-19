import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { Asset, Memory, Prisma, UserSettings } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { AI_RETRY_LIMIT } from '../queue';
import { storage } from '../storage';
import { THUMB_SIZE, resized } from '../extract/images';
import { AiRefusal, AiUnavailable, ai, type ImageMime } from '../ai';
import { chunkText, toVector } from '../ai/chunks';
import { describePhoto, enrichText, type PhotoDescription } from '../ai/enrich';
import { canonicalCategory, listCategories } from '../services/categories';
import { cleanTags, upsertTags } from '../services/memories';

/**
 * AI over a ready memory, in three steps; each one is skipped when its input hasn't changed:
 * 1. photos — a description of each photo, the text on it, a product from a price tag;
 * 2. text — a summary, suggested tags and a suggested category;
 * 3. index — the text cut into chunks with embeddings, for search by meaning and the chat.
 * AI only fills empty fields and suggests: what the user typed stays. A failed AI step never
 * fails the memory — it stays ready, just without that step's result.
 */

const MAX_PHOTOS = 10;
const MAX_SUGGESTED_TAGS = 5;

type Row = Memory & {
  assets: Asset[];
  tags: { status: 'accepted' | 'suggested'; tag: { id: string; name: string } }[];
};

type Settings = Pick<
  UserSettings,
  'aiSummary' | 'aiTags' | 'aiCategory' | 'aiOcr' | 'taggingInstructions' | 'categorizationInstructions' | 'visionInstructions' | 'urlInstructions' | 'fileInstructions' | 'textInstructions'
>;

const DEFAULT_SETTINGS: Settings = {
  aiSummary: true,
  aiTags: true,
  aiCategory: true,
  aiOcr: true,
  taggingInstructions: null,
  categorizationInstructions: null,
  visionInstructions: null,
  urlInstructions: null,
  fileInstructions: null,
  textInstructions: null,
};

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

function load(memoryId: string) {
  return prisma.memory.findUnique({
    where: { id: memoryId },
    include: {
      assets: { orderBy: { position: 'asc' } },
      tags: { select: { status: true, tag: { select: { id: true, name: true } } } },
    },
  }) as Promise<Row | null>;
}

export async function aiMemory(memoryId: string, attempt = 0): Promise<void> {
  const models = ai();
  if (!models.enrich && !models.embed) return;
  const first = await load(memoryId);
  // Not ready yet: processing hands the memory over when it's done
  if (!first || first.status !== 'ready') return;
  let m: Row = first;
  const settings = (await prisma.userSettings.findUnique({ where: { userId: m.userId } })) ?? DEFAULT_SETTINGS;
  const started = Date.now();
  const done: string[] = [];

  const steps: [string, (m: Row) => Promise<boolean>][] = [
    ['photos', (x) => photos(x, settings)],
    ['enrich', (x) => enrich(x, settings)],
    ['index', index],
  ];
  let retry: unknown = null;
  for (const [name, step] of steps) {
    try {
      // A step that changed the memory: the next one sees the change
      if (await step(m)) {
        done.push(`${name} done`);
        const next = await load(memoryId);
        if (!next) return; // deleted meanwhile
        m = next;
      } else done.push(`${name} unchanged`);
    } catch (e) {
      done.push(`${name} failed`);
      if (e instanceof AiUnavailable && attempt < AI_RETRY_LIMIT) {
        // pg-boss repeats the job later; the steps already done are skipped by their hashes
        retry = e;
        console.warn(`[ai] ${name}`, memoryId, e.message);
        break;
      } else {
        // A refusal is the model's choice, not a bug
        (e instanceof AiRefusal ? console.warn : console.error)(`[ai] ${name}`, memoryId, e instanceof Error ? e.message : e);
      }
    }
  }
  // One line per run: what each step did (unchanged = its input was the same as last time)
  console.log(`[ai] ${memoryId} ${done.join(', ')}${retry ? ', will try again' : ''} in ${Date.now() - started} ms (try ${attempt + 1})`);
  if (retry) throw retry;
}

/* ───────────── 1. Photos ───────────── */

/** Image memories and products without a link: the text comes from their photos */
function photosOwnText(m: Memory) {
  return (m.kind === 'image' || (m.kind === 'product' && !m.url)) && !m.contentHtml;
}

function photoText(d: PhotoDescription, ocr: boolean) {
  const lines = [[d.title, d.description].map((s) => s.trim()).filter(Boolean).join('. ')];
  if (ocr && d.text.trim()) lines.push(`Text on the photo:\n${d.text.trim()}`);
  if (d.product?.name) {
    const price = d.product.price !== null ? ` — ${d.product.price}${d.product.currency ? ` ${d.product.currency}` : ''}` : '';
    lines.push(`Product: ${d.product.name}${price}${d.product.store ? `, ${d.product.store}` : ''}`);
  }
  return lines.filter(Boolean).join('\n');
}

async function readPhoto(a: Asset): Promise<{ data: Buffer; mime: ImageMime } | null> {
  if (a.thumbPath) {
    const thumb = await storage.readBuffer(a.thumbPath);
    if (thumb) return { data: thumb, mime: 'image/webp' };
  }
  const buf = await storage.readBuffer(a.path);
  return buf ? { data: (await resized(buf, THUMB_SIZE)).data, mime: 'image/webp' } : null;
}

/** One photo: the model; if it declines — once more, neutrally; then the local fallback; then nothing */
async function describe(m: Row, a: Asset, s: Settings): Promise<PhotoDescription | null> {
  const img = await readPhoto(a);
  if (!img) return null;
  const gen = ai().enrich!;
  const input = { image: img.data, mime: img.mime, note: m.note, title: m.title, instructions: s.visionInstructions };
  try {
    return await describePhoto(gen, input);
  } catch (e) {
    if (!(e instanceof AiRefusal)) throw e;
  }
  try {
    return await describePhoto(gen, input, { retry: true });
  } catch (e) {
    if (!(e instanceof AiRefusal)) throw e;
  }
  const fallback = ai().visionFallback;
  if (fallback) {
    try {
      const description = await fallback(img.data, m.note ?? undefined);
      return { title: '', description, type: 'other', text: '', product: null };
    } catch (e) {
      console.warn('[ai] vision fallback', m.id, e instanceof Error ? e.message : e);
    }
  }
  console.warn('[ai] photo left without a description', m.id, a.id);
  return null;
}

async function photos(m: Row, s: Settings): Promise<boolean> {
  if (!ai().enrich || !photosOwnText(m)) return false;
  const images = m.assets.filter((a) => a.kind === 'image').slice(0, MAX_PHOTOS);
  // caption: null — not described yet (or reset for a reindex); '' — tried, nothing came out
  if (!images.length || images.every((a) => a.caption !== null)) return false;

  // All photos together: the memory's text is made from all of them
  const described: (PhotoDescription | null)[] = [];
  for (const a of images) described.push(await describe(m, a, s));

  const texts = described.map((d, i) => (d ? (images.length > 1 ? `Photo ${i + 1}: ` : '') + photoText(d, s.aiOcr) : '')).filter(Boolean);
  const data: Prisma.MemoryUpdateManyMutationInput = { contentText: texts.join('\n\n') || null };
  const first = described.find((d) => d?.title.trim());
  const product = described.find((d) => d?.product?.name || d?.product?.price != null)?.product;
  if (m.kind === 'product' && product) {
    if (!m.title.trim() && product.name?.trim()) data.title = product.name.trim().slice(0, 500);
    if (m.price === null && product.price != null && product.price >= 0 && product.price < 1e10) {
      data.price = Math.round(product.price * 100) / 100;
      const currency = product.currency?.trim().toUpperCase();
      if (m.currency === null && currency && /^[A-Z]{3}$/.test(currency)) data.currency = currency;
    }
    if (m.store === null && product.store?.trim()) data.store = product.store.trim().slice(0, 200);
  }
  if (!m.title.trim() && !data.title && first) data.title = first.title.trim().replace(/\.$/, '').slice(0, 500);

  await prisma.$transaction([
    ...images.map((a, i) =>
      prisma.asset.updateMany({ where: { id: a.id }, data: { caption: described[i]?.title.trim().slice(0, 300) || described[i]?.description.trim().slice(0, 300) || '' } }),
    ),
    prisma.memory.updateMany({ where: { id: m.id, contentHtml: null }, data }),
  ]);
  return true;
}

/* ───────────── 2. Summary, tags, category ───────────── */

function kindInstructions(m: Memory, s: Settings) {
  if (m.kind === 'file') return s.fileInstructions;
  if (m.kind === 'note' || m.kind === 'answer') return s.textInstructions;
  if (m.kind === 'image' || (m.kind === 'product' && !m.url)) return s.visionInstructions;
  return s.urlInstructions;
}

function siteOf(m: Memory) {
  if (m.siteName) return m.siteName;
  try {
    return m.url ? new URL(m.url).hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

async function enrich(m: Row, s: Settings): Promise<boolean> {
  const gen = ai().enrich;
  const wantSummary = s.aiSummary;
  const wantTags = s.aiTags;
  const wantCategory = s.aiCategory && !m.category;
  if (!gen || (!wantSummary && !wantTags && !wantCategory)) return false;
  const text = [m.excerpt, m.contentText].filter(Boolean).join('\n\n');
  if (!m.title.trim() && !text.trim() && !m.note?.trim()) return false;

  const accepted = m.tags.filter((t) => t.status === 'accepted').map((t) => t.tag.name);
  const [ownTags, categories] = await Promise.all([
    // The user's tags (not AI's leftovers), most used first
    prisma.tag.findMany({
      where: { userId: m.userId, memories: { some: { status: 'accepted' } } },
      select: { name: true },
      orderBy: { memories: { _count: 'desc' } },
      take: 200,
    }),
    listCategories(m.userId),
  ]);
  const input = {
    kind: m.kind,
    title: m.title,
    url: m.url,
    site: siteOf(m),
    note: m.note,
    text,
    existingTags: ownTags.map((t) => t.name),
    categories,
    instructions: {
      kind: kindInstructions(m, s),
      tagging: wantTags ? s.taggingInstructions : null,
      categorization: wantCategory ? s.categorizationInstructions : null,
    },
  };
  // What the answer depends on; the user's whole tag list would make every new tag re-enrich everything
  const hash = sha1(JSON.stringify([gen.model, { ...input, existingTags: undefined, categories: undefined }, wantSummary, wantTags, wantCategory]));
  if (hash === m.aiHash) return false;

  const r = await enrichText(gen, input);

  await prisma.$transaction(async (tx) => {
    const data: Prisma.MemoryUpdateManyMutationInput = { aiHash: hash };
    if (wantSummary) data.summary = r.summary.trim().slice(0, 2000) || null;
    if (wantCategory) data.suggestedCategory = r.category ? canonicalCategory(r.category, categories) : null;
    const { count } = await tx.memory.updateMany({ where: { id: m.id }, data });
    if (!count || !wantTags) return;
    const taken = new Set(accepted);
    const names = cleanTags(r.tags)
      .filter((t) => !taken.has(t))
      .slice(0, MAX_SUGGESTED_TAGS);
    await tx.memoryTag.deleteMany({ where: { memoryId: m.id, status: 'suggested' } });
    const tags = await upsertTags(tx, m.userId, names);
    if (tags.length) {
      await tx.memoryTag.createMany({ data: tags.map((t) => ({ memoryId: m.id, tagId: t.id, status: 'suggested' as const })), skipDuplicates: true });
    }
  });
  return true;
}

/* ───────────── 3. Index ───────────── */

/** Everything a search or the chat may need to find this memory by */
export function indexText(m: Row) {
  const accepted = m.tags.filter((t) => t.status === 'accepted').map((t) => t.tag.name);
  const product =
    m.kind === 'product'
      ? [m.price !== null ? `Price: ${m.price.toString()}${m.currency ? ` ${m.currency}` : ''}` : '', m.store ? `Store: ${m.store}` : ''].filter(Boolean).join('. ')
      : '';
  return [
    siteOf(m) ? `Site: ${siteOf(m)}` : '',
    m.category ? `Category: ${m.category}` : '',
    accepted.length ? `Tags: ${accepted.join(', ')}` : '',
    product,
    m.note ? `Note: ${m.note}` : '',
    m.summary ?? '',
    m.excerpt && m.excerpt !== m.summary ? m.excerpt : '',
    m.contentText ?? '',
  ]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n');
}

async function index(m: Row): Promise<boolean> {
  const embed = ai().embed;
  if (!embed) return false;
  const title = m.title.trim();
  const body = indexText(m);
  const hash = sha1(JSON.stringify([embed.model, title, body]));
  if (hash === m.indexHash) return false;

  const chunks = chunkText(body || title, body ? title : '');
  const vectors = chunks.length ? await embed.embed(chunks.map((c) => c.content), 'document') : [];
  if (vectors.length !== chunks.length || vectors.some((v) => v.length !== embed.dimensions)) {
    throw new Error(`${embed.model}: unexpected embeddings for ${chunks.length} chunks`);
  }

  await prisma.$transaction(async (tx) => {
    // The memory might have been deleted meanwhile — then there is nothing to index
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM memories WHERE id = ${m.id} FOR UPDATE`;
    if (!locked.length) return;
    await tx.chunk.deleteMany({ where: { memoryId: m.id } });
    for (const [i, c] of chunks.entries()) {
      await tx.$executeRaw`
        INSERT INTO chunks (id, "memoryId", "userId", position, content, "tokenCount", embedding, "embeddingModel")
        VALUES (${randomUUID()}, ${m.id}, ${m.userId}, ${c.position}, ${c.content}, ${c.tokenCount}, ${toVector(vectors[i])}::vector, ${embed.model})`;
    }
    // Raw: indexing isn't an edit, updatedAt stays
    await tx.$executeRaw`UPDATE memories SET "indexHash" = ${hash}, "indexedAt" = now() WHERE id = ${m.id}`;
  });
  // Indexed: "index done" in the log (the last step: nothing after it reloads the memory)
  return true;
}
