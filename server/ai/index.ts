import 'server-only';
import { anthropicGenerator } from './anthropic';
import { fakeAi } from './fake';
import { tavilySearch } from './tavily';
import type { Ai } from './types';
import { visionCpu } from './vision-cpu';
import { voyageEmbedder } from './voyage';

export * from './types';

/**
 * Which models the app uses — from the environment:
 * - AI_PROVIDER: anthropic (default) | fake (e2e) | off
 * - AI_MODEL (enrichment, photos; default claude-haiku-5-5), AI_CHAT_MODEL (default AI_MODEL)
 * - ANTHROPIC_API_KEY, VOYAGE_API_KEY (embeddings), TAVILY_KEY (web search in chat),
 *   VISION_CPU_URL (fallback for photos the model declines)
 * Each part works on its own: without a key that part is off — without Voyage search stays
 * word-based, without Claude memories are saved without summaries, and so on.
 */

/** A key that is set and isn't the .env.example placeholder ("your-…") */
export function secret(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v && !/^your[-_]/i.test(v) ? v : undefined;
}

const NONE: Ai = { enrich: null, chat: null, embed: null, web: null, visionFallback: null };

function build(): Ai {
  const provider = process.env.AI_PROVIDER || 'anthropic';
  if (provider === 'fake') return fakeAi;
  if (provider === 'off') return NONE;
  if (provider !== 'anthropic') {
    console.warn(`[ai] unknown AI_PROVIDER "${provider}" — AI is off`);
    return NONE;
  }
  const claude = secret('ANTHROPIC_API_KEY');
  const voyage = secret('VOYAGE_API_KEY');
  const tavily = secret('TAVILY_KEY');
  const model = process.env.AI_MODEL || process.env.LLM_MODEL || 'claude-haiku-5-5';
  const chatModel = process.env.AI_CHAT_MODEL || model;
  return {
    enrich: claude ? anthropicGenerator(claude, model, 'low') : null,
    chat: claude ? anthropicGenerator(claude, chatModel, 'medium') : null,
    embed: voyage ? voyageEmbedder(voyage) : null,
    web: tavily ? tavilySearch(tavily) : null,
    visionFallback: process.env.VISION_CPU_URL ? visionCpu(process.env.VISION_CPU_URL) : null,
  };
}

const g = globalThis as unknown as { __ai?: Ai };

/** The models of this process (the environment doesn't change while it runs) */
export function ai(): Ai {
  if (!g.__ai) {
    g.__ai = build();
    const on = Object.entries(g.__ai)
      .filter(([, v]) => v)
      .map(([k]) => k);
    console.log(`[ai] ${on.length ? on.join(', ') : 'off (no keys)'}`);
  }
  return g.__ai;
}
