/**
 * A search that reads as a question gets an answer from the memories next to its results:
 * it ends with "?" or starts with a question word (English or Russian). A few words to look for
 * ("vector search", "#travel") are just a search.
 */
const QUESTION_WORDS = new Set([
  // English
  'what', 'whats', "what's", 'why', 'how', 'when', 'where', 'who', 'whom', 'whose', 'which',
  'is', 'are', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'should', 'would', 'will', 'have', 'has', 'had',
  // Russian
  'что', 'чем', 'чего', 'почему', 'зачем', 'как', 'каким', 'когда', 'где', 'куда', 'откуда', 'кто', 'кому', 'кого',
  'какой', 'какая', 'какое', 'какие', 'каких', 'каков', 'сколько', 'чей', 'чья', 'чьё', 'чье', 'чьи', 'ли', 'можно', 'нужно',
]);

export function isQuestion(query: string) {
  const q = query.trim();
  if (q.length < 3 || q.startsWith('#')) return false;
  if (q.endsWith('?')) return true;
  const words = q.toLowerCase().split(/\s+/);
  // "what I read about vector search": a question word and more than a word or two
  return words.length >= 3 && QUESTION_WORDS.has(words[0].replace(/[^\p{L}']/gu, ''));
}
