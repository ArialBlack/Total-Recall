import 'server-only';
import { logUsage } from './usage';
import { AiUnavailable, type EmbedKind, type Embedder } from './types';

/**
 * Voyage embeddings (voyage-4, 1024 dimensions — the `vector(1024)` column).
 * Keys from the Voyage platform (dash.voyageai.com, "pa-…") work with api.voyageai.com, keys from
 * MongoDB Atlas — with ai.mongodb.com: the endpoint is picked by the key, VOYAGE_API_URL overrides it.
 * `input_type` document / query makes Voyage prefix them differently, which improves search.
 */

const DIMENSIONS = 1024;
/** Texts per request, and a rough budget of characters (Voyage limits tokens per request) */
const BATCH = 64;
const BATCH_CHARS = 200_000;
const ATTEMPTS = 4;

interface VoyageResponse {
  data: { embedding: number[]; index: number }[];
  usage?: { total_tokens: number };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Splits texts into requests by count and by size */
function batches(texts: string[]) {
  const out: string[][] = [];
  let cur: string[] = [];
  let size = 0;
  for (const t of texts) {
    if (cur.length && (cur.length >= BATCH || size + t.length > BATCH_CHARS)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(t);
    size += t.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

export function voyageEmbedder(apiKey: string): Embedder {
  const model = process.env.EMBEDDING_MODEL || 'voyage-4';
  const url =
    process.env.VOYAGE_API_URL ||
    (apiKey.startsWith('pa-') ? 'https://api.voyageai.com/v1/embeddings' : 'https://ai.mongodb.com/v1/embeddings');
  // Tuned on voyage-4 (live check, 2026-12-15): right answers 0.49–0.73 (a one-word Russian query to
  // an English photo description ~0.37), unrelated memories up to ~0.42, the odd one ~0.5 — next to
  // a strong best match, which the relative cut handles; memory ↔ memory: related ≥ 0.45,
  // unrelated 0.30–0.44
  const minSimilarity = Number(process.env.AI_MIN_SIMILARITY) || 0.36;

  async function request(input: string[], kind: EmbedKind): Promise<number[][]> {
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, input, input_type: kind, output_dimension: DIMENSIONS }),
          signal: AbortSignal.timeout(60_000),
        });
      } catch (e) {
        if (attempt >= ATTEMPTS) throw new AiUnavailable(`Voyage: ${e instanceof Error ? e.message : e}`);
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (res.ok) {
        const body = (await res.json()) as VoyageResponse;
        if (body.data.length !== input.length) throw new Error(`Voyage returned ${body.data.length} vectors for ${input.length} texts`);
        logUsage(`embed-${kind}`, model, body.usage?.total_tokens ?? 0);
        return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
      }
      const text = (await res.text().catch(() => '')).slice(0, 300);
      const temporary = res.status === 429 || res.status >= 500;
      if (!temporary) throw new Error(`Voyage ${res.status}: ${text}`);
      if (attempt >= ATTEMPTS) throw new AiUnavailable(`Voyage ${res.status}: ${text}`);
      await sleep(1000 * 2 ** attempt);
    }
  }

  return {
    model,
    dimensions: DIMENSIONS,
    minSimilarity,
    relativeSimilarity: 0.75,
    relatedSimilarity: Number(process.env.AI_RELATED_SIMILARITY) || 0.45,
    async embed(texts, kind) {
      const out: number[][] = [];
      for (const b of batches(texts)) out.push(...(await request(b, kind)));
      return out;
    },
  };
}
