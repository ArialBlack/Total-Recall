/**
 * The one rule for tag names (server and UI): lowercase, letters (Latin and Cyrillic),
 * digits and dashes; spaces become dashes; up to 50 characters.
 */
export function normalizeTag(tag: string): string {
  return tag
    .toLowerCase()
    .trim()
    .replace(/^#+/, '')
    .replace(/[^а-яёa-z0-9\s-]/gi, '')
    .trim()
    .replace(/\s+/g, '-')
    .substring(0, 50);
}
