import 'server-only';
import { AiUnavailable, type WebSearch, type WebResult } from './types';

/** Tavily web search (1000 free searches a month): a few results with an excerpt of each page */
export function tavilySearch(apiKey: string): WebSearch {
  return {
    async search(query, signal) {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query: query.slice(0, 400), max_results: 5, search_depth: 'basic' }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).slice(0, 300);
        if (res.status === 429 || res.status >= 500) throw new AiUnavailable(`Tavily ${res.status}: ${text}`);
        throw new Error(`Tavily ${res.status}: ${text}`);
      }
      const body = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
      console.log('[ai] web-search tavily 1 credit');
      return (body.results ?? [])
        .filter((r): r is Required<typeof r> => !!r.url && /^https?:\/\//.test(r.url))
        .map((r): WebResult => ({ title: (r.title || r.url).slice(0, 300), url: r.url, content: (r.content ?? '').slice(0, 1500) }));
    },
  };
}
