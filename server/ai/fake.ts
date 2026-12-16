import 'server-only';
import sharp from 'sharp';
import { visionCpu } from './vision-cpu';
import { AiRefusal, type Ai, type Embedder, type Generator, type JsonRequest, type StreamEvent, type StreamRequest, type WebSearch } from './types';

/**
 * A deterministic stand-in for the real models, for e2e (AI_PROVIDER=fake).
 * It runs through the same code as the real providers — prompts are built, answers parsed and
 * applied — only the "model" is a few rules. Markers in the content drive the unhappy paths:
 * "[ai-fail]" — a failure, "[ai-refuse]" — the model declines.
 */

/* ───────────── Embeddings: hashed word stems + a few synonyms ───────────── */

/** Words that mean the same for the fake: a memory is found without sharing a word with the query */
const SYNONYMS: string[][] = [
  ['car', 'automobile', 'auto', 'vehicle', 'машина', 'автомобиль'],
  ['cat', 'kitten', 'кот', 'кошка', 'котенок', 'котёнок'],
  ['dog', 'puppy', 'собака', 'пес', 'пёс', 'щенок'],
  ['red', 'crimson', 'scarlet', 'красный'],
  ['green', 'зеленый', 'зелёный'],
  ['blue', 'azure', 'синий', 'голубой'],
  ['recipe', 'dish', 'рецепт', 'блюдо'],
  ['trip', 'travel', 'journey', 'поездка', 'путешествие'],
  ['film', 'movie', 'фильм', 'кино'],
];
const CANON = new Map(SYNONYMS.flatMap((g) => g.map((w) => [w, g[0]] as const)));

const STOP = new Set(
  (
    'the a an and or of to in on for with is are was be it this that at by from as about what which who how when where why do does i you my me we our ' +
    'и в на с по о об к у за из от до для это что как где когда кто ли не но а или мой моя мои я ты мы'
  ).split(' ')
);

function stem(w: string) {
  if (CANON.has(w)) return CANON.get(w)!;
  for (const end of ['ings', 'ing', 'ies', 'es', 'ed', 's', 'ами', 'ями', 'ов', 'ев', 'ах', 'ях', 'ой', 'ей', 'ом', 'ы', 'и', 'а', 'я', 'е', 'у', 'ю']) {
    if (w.length - end.length >= 3 && w.endsWith(end)) {
      const s = w.slice(0, -end.length);
      return CANON.get(s) ?? s;
    }
  }
  return w;
}

export function fakeTokens(text: string) {
  return (text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const DIMENSIONS = 1024;

function vector(text: string) {
  const v = new Array<number>(DIMENSIONS).fill(0);
  for (const t of fakeTokens(text)) {
    const h = hash(t);
    v[h % DIMENSIONS] += h & 0x80000000 ? -1 : 1;
  }
  const norm = Math.hypot(...v);
  // An empty text still needs a valid (non-zero) vector
  if (!norm) {
    v[0] = 1;
    return v;
  }
  return v.map((x) => x / norm);
}

const fakeEmbedder: Embedder = {
  model: 'fake-embed',
  dimensions: DIMENSIONS,
  minSimilarity: 0.3,
  relativeSimilarity: 0,
  relatedSimilarity: 0.3,
  async embed(texts) {
    if (texts.some((t) => t.includes('[ai-fail]'))) throw new Error('fake: embeddings failed');
    return texts.map(vector);
  },
};

/* ───────────── Web search ───────────── */

const fakeWeb: WebSearch = {
  async search(query) {
    const slug = encodeURIComponent(query.toLowerCase().replace(/\s+/g, '-').slice(0, 40));
    return [
      { title: `Web: ${query}`, url: `https://example.com/${slug}`, content: `What the web says about ${query}.` },
      { title: `More on ${query}`, url: `https://example.org/${slug}`, content: `Another page about ${query}.` },
    ];
  },
};

/* ───────────── Generation ───────────── */

function textOf(req: JsonRequest<unknown>) {
  return req.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
}

function markers(text: string) {
  if (text.includes('[ai-fail]')) throw new Error('fake: the model failed');
  if (text.includes('[ai-refuse]')) throw new AiRefusal('fake');
}

/** "tag:x" / "category:x" in the user's instructions — proof that the instructions reach the model */
function directives(system: string, name: string) {
  return [...system.matchAll(new RegExp(`${name}:([\\p{L}\\p{N}-]+)`, 'gu'))].map((m) => m[1]);
}

/** A photo by its main color; a green one is a price tag */
async function vision(req: JsonRequest<unknown>) {
  markers(textOf(req));
  const image = req.parts.find((p) => p.type === 'image');
  if (!image || image.type !== 'image') throw new Error('fake: no image');
  const { channels } = await sharp(image.data).stats();
  const [r, g, b] = channels.map((c) => c.mean);
  const color =
    Math.max(r, g, b) - Math.min(r, g, b) < 30 ? (r > 200 ? 'white' : r < 50 ? 'black' : 'gray') : r >= g && r >= b ? 'red' : g >= b ? 'green' : 'blue';
  if (color === 'green') {
    return {
      title: 'Price tag: Green tea',
      description: 'A price tag on a shelf, mostly green color.',
      type: 'price_tag',
      text: 'GREEN TEA\n4.99',
      product: { name: 'Green tea', price: 4.99, currency: 'USD', store: 'Fake Market' },
    };
  }
  return {
    title: `A ${color} picture`,
    description: `A photo with mostly ${color} color.`,
    type: 'photo',
    text: color === 'blue' ? 'BLUE SIGN 42' : '',
    product: null,
  };
}

const CATEGORY_WORDS: Record<string, string[]> = {
  Recipes: ['recipe', 'soup', 'cook', 'cooking', 'dish', 'рецепт', 'суп'],
  Travel: ['trip', 'travel', 'flight', 'hotel', 'поездка', 'путешествие'],
  Development: ['code', 'programming', 'typescript', 'javascript', 'api', 'postgres', 'pgvector', 'код'],
  Movies: ['film', 'movie', 'cinema', 'фильм', 'кино'],
  Shopping: ['price', 'buy', 'product', 'store', 'shop', 'tea'],
  Finance: ['money', 'budget', 'bank', 'invest', 'деньги'],
};

/** Summary — the first sentence; tags — the most frequent words; category — by keywords */
function enrich(req: JsonRequest<unknown>) {
  const text = textOf(req);
  const memory = text.match(/<memory>([\s\S]*)<\/memory>/)?.[1] ?? text;
  markers(memory);
  const content = memory.match(/<content>\n?([\s\S]*?)\n?<\/content>/)?.[1].replace('(no text)', '').trim() ?? '';
  const title = memory.match(/^Title: (.*)$/m)?.[1] ?? '';
  const note = memory.match(/^Note from the user: (.*)$/m)?.[1] ?? '';
  const all = [title, note, content].join(' ');

  const summary = content.length > 40 ? (content.match(/^[\s\S]*?[.!?](\s|$)/)?.[0] ?? content).trim().slice(0, 300) : '';
  const counts = new Map<string, number>();
  for (const w of all.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const frequent = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([w]) => w);
  const words = new Set(all.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const category =
    directives(req.system, 'category')[0] ?? Object.entries(CATEGORY_WORDS).find(([, ws]) => ws.some((w) => words.has(w)))?.[0] ?? null;
  return { summary, tags: [...directives(req.system, 'tag'), ...frequent], category };
}

/**
 * The chat, in its two steps. From the memories: names those that share a word (or a synonym) with
 * the question, citing them. Beyond them: "web" in the question searches the web and tells the first
 * result ("announce": saying first that it will search, as a real model does); otherwise NONE.
 */
async function* chat(req: StreamRequest): AsyncGenerator<StreamEvent, void> {
  const last = req.messages[req.messages.length - 1];
  const text = typeof last.content === 'string' ? last.content : last.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
  const beyond = text.includes('<answer-from-memories>');
  const question = text.replace(/<memories>[\s\S]*?<\/memories>|<answer-from-memories>[\s\S]*?<\/answer-from-memories>/, '').trim();
  if (question.includes('[ai-fail]')) throw new Error('fake: the model failed');
  if (question.includes('[ai-refuse]')) throw new AiRefusal('fake');
  const words = (s: string): StreamEvent[] => (s.match(/\S+\s*/g) ?? []).map((text) => ({ type: 'text', text }));

  if (beyond) {
    const web = req.tools?.find((t) => t.name === 'web_search');
    if (!web || !/\bweb\b/i.test(question)) return yield* words('NONE');
    if (/\bannounce\b/i.test(question)) yield* words('Let me look this up on the web.');
    const input = { query: question.replace(/\b(web|announce)\b/gi, '').replace(/\s+/g, ' ').trim() || question };
    yield { type: 'tool-start', name: web.name, input };
    const out = await web.run(input, req.signal);
    yield { type: 'tool-done', name: web.name, input, data: out.data };
    const first = out.text.match(/^\[(W\d+)\] (.*?) — /);
    return yield* words(first ? `The web says: ${first[2]} [${first[1]}]` : 'NONE');
  }

  const memories = text.match(/<memories>\n?([\s\S]*?)\n?<\/memories>/)?.[1] ?? '';
  const asked = new Set(fakeTokens(question));
  const blocks = memories.split(/\n(?=\[\d+\] )/).filter((b) => /^\[\d+\] /.test(b));
  const relevant = blocks
    .map((b) => ({ n: b.match(/^\[(\d+)\]/)![1], title: b.match(/^\[\d+\] (.*?) — /)?.[1] ?? '', tokens: fakeTokens(b) }))
    .filter((b) => blocks.length === 1 || b.tokens.some((t) => asked.has(t)));
  let answer = relevant.length
    ? `From your memories: ${relevant.map((b) => `**${b.title}** [${b.n}]`).join(', ')}.`
    : 'I couldn’t find this in your memories.';
  answer += ` (${req.messages.filter((m) => m.role === 'user').length} questions so far)`;
  yield* words(answer);
}

/** Answers per task */
type JsonHandler = (req: JsonRequest<unknown>) => unknown;
const jsonTasks: Record<string, JsonHandler> = { vision, enrich };

const fakeGenerator: Generator = {
  model: 'fake',
  async json<T>(req: JsonRequest<T>): Promise<T> {
    const handler = jsonTasks[req.task];
    if (!handler) throw new Error(`fake: no answer for task "${req.task}"`);
    return req.schema.parse(await handler(req as JsonRequest<unknown>));
  },
  stream: chat,
};

export const fakeAi: Ai = {
  enrich: fakeGenerator,
  chat: fakeGenerator,
  embed: fakeEmbedder,
  web: fakeWeb,
  // The real vision-cpu when it is set: "[ai-refuse]" checks the fallback for free (e2e sets none)
  visionFallback: process.env.VISION_CPU_URL ? visionCpu(process.env.VISION_CPU_URL) : null,
};
