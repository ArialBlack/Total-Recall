import type { MemoryKind, TodoVerb } from '../types';

/**
 * Which to-do fits a memory: a movie → watch, a book → read, a product → buy.
 * Plain rules over what is known before AI (shared by the UI and the server; AI refines it later).
 */
export function suggestVerb(m: {
  kind: MemoryKind;
  url?: string;
  title?: string;
  siteName?: string;
  category?: string;
  tags?: string[];
}): TodoVerb {
  if (m.kind === 'product') return 'buy';
  const text = [m.category, ...(m.tags ?? []), m.url, m.siteName, m.title].filter(Boolean).join(' ').toLowerCase();
  if (/movie|film|series|trailer|imdb|letterboxd|kinopoisk|кино|фильм|сериал/.test(text)) return 'watch';
  if (/\bbooks?\b|goodreads|reading|livelib|книг/.test(text)) return 'read';
  if (/\bgames?\b|steam|nintendo|playstation|xbox|\bигр/.test(text)) return 'play';
  if (/podcast|album|music|spotify|soundcloud|bandcamp|музык|подкаст/.test(text)) return 'listen';
  if (/recipe|cooking|pasta|baking|рецепт/.test(text)) return 'cook';
  if (/travel|museum|restaurant|\bplace|booking\.com|tripadvisor|maps\.google|музей|ресторан/.test(text)) return 'visit';
  return 'do';
}
