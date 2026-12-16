import 'server-only';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { normalizeTag } from '@/ui/lib/tags';
import type { Memory, SearchQuery, SearchResults } from '@/ui/types';
import { ai } from '../ai';
import { toVector } from '../ai/chunks';
import { memoryQuerySchema, whereFor } from './memories';
import { memoryInclude, toMemoryView } from './memory-view';

/*
 * Search in two halves, fused in one SQL query:
 * - by words: full-text search over `memories."searchVector"` (generated: title A; tags, excerpt, summary,
 *   note, site, store, category B; text C; domain D — see the migrations). The russian config stems
 *   Cyrillic with russian_stem and Latin with english_stem, so "running" finds "run", "поездки" — "поездка";
 * - by meaning: the query's embedding against the memories' chunks (pgvector, cosine), the best chunk
 *   per memory, above the model's similarity threshold — "car" finds a note about an automobile.
 * The two rankings are merged with reciprocal rank fusion (RRF, k = 60): a memory high in both wins.
 * Next to the meaning, words match their forms only (no prefixes), and the "some of the words" fallback
 * runs only when nothing matched by meaning: both made noise on real data ("кот" → "который").
 * Without embeddings (no key, the provider down) it is the search by words alone, as ⌘K always is:
 * with prefixes and the fallback.
 */

export const searchQuerySchema = memoryQuerySchema
  .pick({ kind: true, collectionId: true, from: true, to: true })
  .extend({
    q: z.string().trim().min(1).max(500),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    mode: z.enum(['hybrid', 'words']).optional(),
    match: z.enum(['all', 'any']).optional(),
  })
  .strict() satisfies z.ZodType<SearchQuery>;

const MAX_WORDS = 16;

/** Words of a query: letters and digits only, so they are safe inside to_tsquery */
export function queryWords(q: string): string[] {
  return (q.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, MAX_WORDS);
}

/**
 * to_tsquery text: every word, or any of them. With `prefixes` (the search by words: ⌘K as it is typed)
 * words of 3+ letters and the last one match as prefixes: "osa" finds Osaka. Without them (next to the
 * search by meaning) a word matches its forms only: "кот" isn't "который".
 */
export function tsqueryText(words: string[], match: 'all' | 'any', prefixes = true): string {
  return words
    .map((w, i) => (prefixes && (w.length >= 3 || i === words.length - 1) ? `${w}:*` : w))
    .join(match === 'all' ? ' & ' : ' | ');
}

/** "#travel" alone is a tag filter */
function tagOf(q: string): string | null {
  const m = /^#(\S+)$/u.exec(q.trim());
  return m ? normalizeTag(m[1]) || null : null;
}

const HEADLINE = 'StartSel=**, StopSel=**, MaxWords=28, MinWords=12, MaxFragments=2, FragmentDelimiter=" … "';

type Parsed = z.output<typeof searchQuerySchema>;

/** `input`: a SearchQuery, or the query string's fields (validated here) */
export async function searchMemories(userId: string, input: SearchQuery | Record<string, unknown>): Promise<SearchResults> {
  const query = searchQuerySchema.parse(input);
  const tag = tagOf(query.q);
  if (tag) return byTag(userId, query, tag);

  const words = queryWords(query.q);
  if (!words.length) return { items: [], total: 0, mode: query.mode ?? 'hybrid', match: 'all', nextOffset: null };

  // A `match` belongs to the search by words (the next pages of one)
  if (query.mode !== 'words' && !query.match) {
    const vector = await queryVector(query.q);
    if (vector) return hybrid(userId, query, words, vector);
  }
  if (query.match) return byWords(userId, query, words, query.match);
  const all = await byWords(userId, query, words, 'all');
  // Nothing has every word: the ones with some of them, best first
  if (all.total === 0 && query.offset === 0 && words.length > 1) return byWords(userId, query, words, 'any');
  return all;
}

/** The screen's filters on `memories m` */
function filtersOf(userId: string, query: Pick<Parsed, 'kind' | 'collectionId' | 'from' | 'to'>): Prisma.Sql {
  const filters: Prisma.Sql[] = [Prisma.sql`m."userId" = ${userId}`];
  if (query.kind) filters.push(Prisma.sql`m."kind" = ${query.kind}::"MemoryKind"`);
  if (query.collectionId)
    filters.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "memory_collections" mc WHERE mc."memoryId" = m."id" AND mc."collectionId" = ${query.collectionId})`,
    );
  if (query.from) filters.push(Prisma.sql`m."createdAt" >= ${new Date(query.from)}`);
  if (query.to) filters.push(Prisma.sql`m."createdAt" < ${new Date(query.to)}`);
  return Prisma.join(filters, ' AND ');
}

/* ───────────── By meaning and by words ───────────── */

const RRF_K = 60;
/** Candidates of each half */
const WORD_HITS = 100;
const NEAREST_CHUNKS = 200;
const MEANING_HITS = 100;

/** Query embeddings for 10 minutes: "Show more" and a repeated search don't pay again */
const g = globalThis as unknown as { __queryVectors?: Map<string, { at: number; v: number[] }> };
const CACHE_MS = 10 * 60 * 1000;
const CACHE_SIZE = 500;

/** The query's embedding; null — search by words only (no embeddings, or they failed) */
async function queryVector(q: string): Promise<number[] | null> {
  const embed = ai().embed;
  if (!embed) return null;
  const cache = (g.__queryVectors ??= new Map());
  const key = `${embed.model}\n${q.toLowerCase().replace(/\s+/g, ' ')}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    cache.delete(key);
    cache.set(key, hit); // most recent last
    return hit.v;
  }
  try {
    const [v] = await embed.embed([q], 'query');
    cache.set(key, { at: Date.now(), v });
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
    return v;
  } catch (e) {
    console.warn('[search] by words only:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * pgvector: the HNSW index walks on past rows the filters drop (another user's chunks), instead of
 * stopping at ef_search candidates and returning too few (pgvector ≥ 0.8; older ones ignore it)
 */
const VECTOR_SETTINGS = [Prisma.sql`SET LOCAL hnsw.iterative_scan = relaxed_order`, Prisma.sql`SET LOCAL hnsw.ef_search = 200`];

interface HybridRow {
  id: string;
  total: bigint;
  score: number;
  strong: boolean;
  headline: string | null;
  chunk: string | null;
}

async function hybrid(userId: string, query: Parsed, words: string[], vector: number[]): Promise<SearchResults> {
  const rows = await hybridRows(userId, query, words, vector);
  const total = rows.length ? Number(rows[0].total) : 0;
  const items = await load(rows.map((r) => ({ id: r.id, headline: r.headline, chunk: r.chunk, score: r.score })));
  // "any" — as the search by words says it: nothing has every word, and nothing matched by meaning
  const match = rows.length && !rows[0].strong ? 'any' : 'all';
  return { items, total, mode: 'hybrid', match, nextOffset: next(query, items.length, total) };
}

/**
 * Memories for the chat to answer from: the best of the hybrid search (or by words without embeddings),
 * with the chunk that matched by meaning, if any.
 */
export async function findForChat(
  userId: string,
  q: string,
  { collectionId, exclude }: { collectionId?: string; exclude?: string } = {},
  limit = 8,
): Promise<{ id: string; chunk: string | null }[]> {
  const query = searchQuerySchema.parse({ q: q.slice(0, 500), collectionId, limit: exclude ? limit + 1 : limit });
  const words = queryWords(query.q);
  if (!words.length) return [];
  const vector = await queryVector(query.q);
  let rows: { id: string; chunk: string | null }[];
  if (vector) {
    rows = (await hybridRows(userId, query, words, vector)).map((r) => ({ id: r.id, chunk: r.chunk }));
  } else {
    const all = await byWords(userId, query, words, 'all');
    const found = all.total ? all : await byWords(userId, query, words, 'any');
    rows = found.items.map((m) => ({ id: m.id, chunk: null }));
  }
  // A saved answer asked again isn't its own source
  return rows.filter((r) => r.id !== exclude).slice(0, limit);
}

async function hybridRows(userId: string, query: Parsed, words: string[], vector: number[]): Promise<HybridRow[]> {
  const embed = ai().embed!;
  const where = filtersOf(userId, query);
  const vec = toVector(vector);
  return prisma.$transaction(async (tx) => {
    for (const s of VECTOR_SETTINGS) await tx.$executeRaw(s);
    return tx.$queryRaw<HybridRow[]>`
      WITH q AS (SELECT to_tsquery('russian', ${tsqueryText(words, 'all', false)}) AS qall, to_tsquery('russian', ${tsqueryText(words, 'any', false)}) AS qany),
      -- By meaning: the nearest chunks, the best one per memory, above the threshold and not far
      -- below the best match
      nearest AS (
        SELECT c."memoryId" AS id, c."content", c."embedding" <=> ${vec}::vector AS dist
        FROM "chunks" c JOIN "memories" m ON m."id" = c."memoryId"
        WHERE c."userId" = ${userId} AND c."embeddingModel" = ${embed.model} AND ${where}
        ORDER BY c."embedding" <=> ${vec}::vector
        LIMIT ${NEAREST_CHUNKS}
      ),
      best AS (
        SELECT DISTINCT ON (id) id, "content", dist FROM nearest
        WHERE 1 - dist >= GREATEST(${embed.minSimilarity}::float8, (1 - (SELECT min(dist) FROM nearest)) * ${embed.relativeSimilarity}::float8)
        ORDER BY id, dist
      ),
      by_meaning AS (
        SELECT id, "content", row_number() OVER (ORDER BY dist, id) AS pos FROM best ORDER BY dist LIMIT ${MEANING_HITS}
      ),
      -- By words: every word; only if nothing has them all and nothing matched by meaning, some of them
      all_words AS (
        SELECT m."id", ts_rank(m."searchVector", q.qall) AS rank, true AS full
        FROM "memories" m, q WHERE ${where} AND m."searchVector" @@ q.qall
        ORDER BY rank DESC, m."createdAt" DESC LIMIT ${WORD_HITS}
      ),
      some_words AS (
        SELECT m."id", ts_rank(m."searchVector", q.qany) AS rank, false AS full
        FROM "memories" m, q
        WHERE ${where} AND m."searchVector" @@ q.qany AND NOT EXISTS (SELECT 1 FROM all_words) AND NOT EXISTS (SELECT 1 FROM by_meaning)
        ORDER BY rank DESC, m."createdAt" DESC LIMIT ${WORD_HITS}
      ),
      by_words AS (
        SELECT w."id", w.full, row_number() OVER (ORDER BY w.rank DESC, w."id") AS pos
        FROM (SELECT * FROM all_words UNION ALL SELECT * FROM some_words) w
      ),
      fused AS (
        SELECT coalesce(w."id", v.id) AS id,
          coalesce(1.0 / (${RRF_K} + w.pos), 0) + coalesce(1.0 / (${RRF_K} + v.pos), 0) AS rrf,
          w."id" IS NOT NULL AS words, coalesce(w.full, false) OR v.id IS NOT NULL AS strong, v."content" AS chunk
        FROM by_words w FULL JOIN by_meaning v ON v.id = w."id"
      ),
      ranked AS (
        SELECT f.*, m."createdAt", count(*) OVER () AS total, max(f.rrf) OVER () AS top, bool_or(f.strong) OVER () AS any_strong
        FROM fused f JOIN "memories" m ON m."id" = f.id
        ORDER BY f.rrf DESC, m."createdAt" DESC, f.id DESC
        LIMIT ${query.limit} OFFSET ${query.offset}
      )
      SELECT r.id, r.total, (r.rrf / r.top)::float8 AS score, r.any_strong AS strong, r.chunk,
        CASE WHEN r.words THEN ts_headline('russian', concat_ws(' … ', m."excerpt", m."note", LEFT(m."contentText", 20000)), q.qany, ${HEADLINE}) END AS headline
      FROM ranked r JOIN "memories" m ON m."id" = r.id, q
      ORDER BY r.rrf DESC, r."createdAt" DESC, r.id DESC`;
  });
}

/** Index lines that aren't the memory's words (server/jobs/ai-memory.ts: indexText) */
const META = /^(Site|Category|Tags|Price|Store): /;

/** A chunk that matched by meaning, as a snippet: without the title line and the index's labels */
export function passage(chunk: string, title: string, max = 240) {
  const lines = chunk.split('\n');
  // Chunks start with the memory's title
  if (title.trim() && lines[0] === title.trim().slice(0, 200)) lines.shift();
  const text = lines
    .filter((l) => !META.test(l))
    .map((l) => l.replace(/^Note: /, ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40))}…`;
}

/* ───────────── Related memories ───────────── */

/**
 * Memories close in meaning to this one: the average of its chunks' embeddings against the other
 * memories' chunks, the best chunk per memory, above the related threshold. [] — not indexed yet
 * or no embeddings.
 */
export async function relatedMemories(userId: string, memoryId: string, limit = 4): Promise<Memory[]> {
  const embed = ai().embed;
  if (!embed) return [];
  const rows = await prisma.$transaction(async (tx) => {
    for (const s of VECTOR_SETTINGS) await tx.$executeRaw(s);
    return tx.$queryRaw<{ id: string; dist: number }[]>`
      WITH me AS (
        SELECT avg(c."embedding") AS v FROM "chunks" c
        WHERE c."memoryId" = ${memoryId} AND c."userId" = ${userId} AND c."embeddingModel" = ${embed.model}
      ),
      nearest AS (
        SELECT c."memoryId" AS id, c."embedding" <=> me.v AS dist
        FROM "chunks" c, me
        WHERE me.v IS NOT NULL AND c."userId" = ${userId} AND c."memoryId" <> ${memoryId} AND c."embeddingModel" = ${embed.model}
        ORDER BY c."embedding" <=> me.v
        LIMIT ${NEAREST_CHUNKS}
      )
      SELECT id, min(dist)::float8 AS dist FROM nearest
      GROUP BY id HAVING 1 - min(dist) >= ${embed.relatedSimilarity}
      ORDER BY min(dist), id
      LIMIT ${limit}`;
  });
  return load(rows.map((r) => ({ id: r.id })));
}

/* ───────────── By words ───────────── */

async function byWords(userId: string, query: Parsed, words: string[], match: 'all' | 'any'): Promise<SearchResults> {
  // The page is ranked and counted first; headlines only for its rows (they read the text)
  const rows = await prisma.$queryRaw<{ id: string; total: bigint; highlight: string | null }[]>`
    WITH q AS (SELECT to_tsquery('russian', ${tsqueryText(words, match)}) AS q),
    hits AS (
      SELECT m."id", m."createdAt", ts_rank(m."searchVector", q.q) AS rank, count(*) OVER () AS total
      FROM "memories" m, q
      WHERE ${filtersOf(userId, query)} AND m."searchVector" @@ q.q
      ORDER BY rank DESC, m."createdAt" DESC, m."id" DESC
      LIMIT ${query.limit} OFFSET ${query.offset}
    )
    SELECT h."id", h."total",
      ts_headline('russian', concat_ws(' … ', m."excerpt", m."note", LEFT(m."contentText", 20000)), q.q, ${HEADLINE}) AS highlight
    FROM hits h JOIN "memories" m ON m."id" = h."id", q
    ORDER BY h.rank DESC, h."createdAt" DESC, h."id" DESC`;

  const total = rows.length ? Number(rows[0].total) : 0;
  const items = await load(rows.map((r) => ({ id: r.id, headline: r.highlight })));
  return { items, total, mode: 'words', match, nextOffset: next(query, items.length, total) };
}

async function byTag(userId: string, query: Parsed, tag: string): Promise<SearchResults> {
  const where = whereFor(userId, { kind: query.kind, collectionId: query.collectionId, from: query.from, to: query.to, tag });
  const [rows, total] = await Promise.all([
    prisma.memory.findMany({
      where,
      include: memoryInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: query.offset,
      take: query.limit,
    }),
    prisma.memory.count({ where }),
  ]);
  const items = rows.map((m) => toMemoryView(m));
  return { items, total, mode: query.mode ?? 'hybrid', match: 'all', nextOffset: next(query, items.length, total) };
}

function next(query: Parsed, count: number, total: number) {
  return query.offset + count < total ? query.offset + count : null;
}

interface Hit {
  id: string;
  /** ts_headline: the matched words **marked** (without marks — the words were only in the title) */
  headline?: string | null;
  /** The chunk that matched by meaning */
  chunk?: string | null;
  score?: number;
}

/** Memories in the given order, with their highlights and scores */
async function load(hits: Hit[]): Promise<Memory[]> {
  if (!hits.length) return [];
  const rows = await prisma.memory.findMany({ where: { id: { in: hits.map((h) => h.id) } }, include: memoryInclude });
  const byId = new Map(rows.map((m) => [m.id, m]));
  return hits.flatMap((h) => {
    const m = byId.get(h.id);
    if (!m) return []; // deleted in between
    const view: Memory = toMemoryView(m);
    const highlight = h.headline?.includes('**') ? h.headline.trim() : h.chunk ? passage(h.chunk, m.title) : undefined;
    if (highlight) view.highlight = highlight;
    if (h.score !== undefined) view.score = Math.round(h.score * 100) / 100;
    return [view];
  });
}

/* ───────────── Recent searches ───────────── */

const KEEP = 20;
export const RECENT = 8;

export const rememberSchema = z.object({ q: z.string().trim().min(1).max(500) }).strict();

export async function recentSearches(userId: string, limit = RECENT): Promise<string[]> {
  const rows = await prisma.searchHistory.findMany({
    where: { userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    select: { query: true },
  });
  return rows.map((r) => r.query);
}

/** A search the user ran: on top of the list, once (case aside); only the latest 20 are kept */
export async function rememberSearch(userId: string, input: unknown) {
  const query = rememberSchema.parse(input).q.replace(/\s+/g, ' ').slice(0, 200);
  await prisma.$transaction(async (tx) => {
    await tx.searchHistory.deleteMany({ where: { userId, query: { equals: query, mode: 'insensitive' } } });
    await tx.searchHistory.create({ data: { userId, query } });
    const old = await tx.searchHistory.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: KEEP,
      select: { id: true },
    });
    if (old.length) await tx.searchHistory.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  });
}

export async function clearSearches(userId: string) {
  await prisma.searchHistory.deleteMany({ where: { userId } });
}
