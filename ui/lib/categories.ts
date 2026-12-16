/** Categories everyone starts with; the user's own ones (and AI's new ones they accepted) are added to them */
export const DEFAULT_CATEGORIES = [
  'Articles',
  'Books',
  'Development',
  'Documents',
  'Family',
  'Finance',
  'Games',
  'Health',
  'Ideas',
  'Learning',
  'Movies',
  'Music',
  'Personal',
  'Recipes',
  'Shopping',
  'Travel',
  'Work',
] as const;

/** Defaults plus the user's own, without duplicates (case-insensitive), sorted */
export function mergeCategories(own: string[]) {
  const seen = new Map<string, string>();
  for (const c of [...DEFAULT_CATEGORIES, ...own]) {
    const name = c.trim();
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
