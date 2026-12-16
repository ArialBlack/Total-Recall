import type { z } from 'zod';

/**
 * The AI layer: what the app needs from a model provider, whoever it is.
 * Providers: Claude (anthropic.ts), Voyage embeddings (voyage.ts), Tavily web search (tavily.ts),
 * the local vision-cpu fallback (vision-cpu.ts) and a deterministic fake for e2e (fake.ts).
 * Another provider is one more file implementing these interfaces.
 */

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

export type Part = { type: 'text'; text: string } | { type: 'image'; data: Buffer; mime: ImageMime };

export interface JsonRequest<T> {
  /** What the call is for ("vision", "enrich"): logged with its token usage, and the fake answers by it */
  task: string;
  system: string;
  parts: Part[];
  /** Shape of the answer: the provider returns JSON of this shape or throws */
  schema: z.ZodType<T>;
  maxTokens?: number;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string | Part[];
}

export interface ToolResult {
  /** Goes back to the model */
  text: string;
  /** Goes to the app (for example, the web sources found) */
  data?: unknown;
}

export interface Tool<I = unknown> {
  name: string;
  description: string;
  /** The model's input is checked against it before `run` */
  input: z.ZodType<I>;
  run: (input: I, signal?: AbortSignal) => Promise<ToolResult>;
}

export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'tool-start'; name: string; input: unknown }
  | { type: 'tool-done'; name: string; input: unknown; data?: unknown };

export interface StreamRequest {
  task: string;
  system: string;
  messages: ChatTurn[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools?: Tool<any>[];
  maxTokens?: number;
  /** Rounds of tool calls before the model has to answer (default 2) */
  maxToolRounds?: number;
  /** The task is a decision, not just writing: the model may think first */
  think?: boolean;
  signal?: AbortSignal;
}

export interface Generator {
  readonly model: string;
  json<T>(req: JsonRequest<T>): Promise<T>;
  /** Text deltas as they come; tool calls run in between */
  stream(req: StreamRequest): AsyncGenerator<StreamEvent, void>;
}

export type EmbedKind = 'document' | 'query';

export interface Embedder {
  /** Written to `chunks.embeddingModel`: chunks of another model need reindexing */
  readonly model: string;
  /** Matches the `vector(1024)` column */
  readonly dimensions: number;
  /** Cosine similarity below which a vector match is noise; depends on the model */
  readonly minSimilarity: number;
  /**
   * A search match must also be this share of the best one's similarity (0 — off): a long article
   * always has some chunk a bit above the floor, whatever the query
   */
  readonly relativeSimilarity: number;
  /** Related memories: a memory against memories, a scale of its own (higher than query → memory) */
  readonly relatedSimilarity: number;
  /** One vector per text, in order */
  embed(texts: string[], kind: EmbedKind): Promise<number[][]>;
}

export interface WebResult {
  title: string;
  url: string;
  content: string;
}

export interface WebSearch {
  search(query: string, signal?: AbortSignal): Promise<WebResult[]>;
}

/** Describes a photo the main model declined to describe (vision-cpu) */
export type VisionFallback = (image: Buffer, context?: string) => Promise<string>;

export interface Ai {
  /** Enrichment and photo descriptions */
  enrich: Generator | null;
  chat: Generator | null;
  embed: Embedder | null;
  web: WebSearch | null;
  visionFallback: VisionFallback | null;
}

/*
 * `instanceof` checks the error's name: the bundler may load this module more than once (a route and
 * the provider loaded on demand), and an error from one copy must still match the class of another.
 */

/** The model declined the request (a safety classifier); retrying the same request won't help */
export class AiRefusal extends Error {
  constructor(public category: string | null) {
    super(`The model declined the request${category ? ` (${category})` : ''}`);
    this.name = 'AiRefusal';
  }
  static [Symbol.hasInstance](x: unknown) {
    return x instanceof Error && x.name === 'AiRefusal';
  }
}

/** A temporary failure (rate limit, overload, network): worth retrying later */
export class AiUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiUnavailable';
  }
  static [Symbol.hasInstance](x: unknown) {
    return x instanceof Error && x.name === 'AiUnavailable';
  }
}
