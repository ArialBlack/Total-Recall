import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { ChatSource, Memory } from '@/ui/types';
import { escapeHtml } from '../html';
import { notFound } from '../http';
import { enqueueAi } from '../queue';
import { askAgain, BEYOND } from './chat';
import { getMemory, id } from './memories';
import { toChatMessage } from './memory-view';

/**
 * Saved AI answers: a chat answer (the chat panel, or the answer on the search screen) becomes a
 * memory of kind "answer" — the question as its title, what was found in the memories and what AI
 * added beyond them as two parts, and the sources. "Ask again with fresh data" answers it anew.
 */

/** The answer's text: its part about the memories, and the part "Beyond your memory" (may be empty) */
export function splitAnswer(content: string) {
  const at = content.indexOf(BEYOND);
  if (at < 0) return { fromMemory: content.trim(), beyond: '' };
  return { fromMemory: content.slice(0, at).trim(), beyond: content.slice(at + BEYOND.length).trim() };
}

/** Plain text of an answer (for search, the index and the card): no markup, no citations */
export function answerText(text: string) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/[ \t]*\[\d{1,3}\]/g, '')
    .trim();
}

function domainOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

/**
 * The answer's light markdown as HTML (sanitized again when shown): paragraphs, "- " lists, **bold**,
 * `code`; a citation [n] becomes the number of its memory in the answer's list of memories, or a link
 * to its web page. Unknown citations are dropped.
 */
export function answerHtml(text: string, sources: (Source | null)[]) {
  const memoryNumber = new Map<number, number>();
  sources.forEach((s, i) => s?.section === 'memory' && memoryNumber.set(i + 1, memoryNumber.size + 1));
  const cite = (n: number) => {
    const s = sources[n - 1];
    if (!s) return '';
    if (s.section === 'memory') return `<sup>${memoryNumber.get(n)}</sup>`;
    return `<sup><a href="${escapeHtml(s.url!)}">${escapeHtml(domainOf(s.url!))}</a></sup>`;
  };
  const inline = (line: string) =>
    escapeHtml(line)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/[ \t]*\[(\d{1,3})\]/g, (_, n: string) => cite(Number(n)));

  const html: string[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    let paragraph: string[] = [];
    let list: string[] = [];
    const flush = () => {
      if (paragraph.length) html.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
      if (list.length) html.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`);
      paragraph = [];
      list = [];
    };
    for (const raw of block.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const item = /^[-*•] +(.*)$/.exec(line);
      if (item) {
        if (paragraph.length) flush();
        list.push(item[1]);
      } else {
        if (list.length) flush();
        paragraph.push(line);
      }
    }
    flush();
  }
  return html.join('');
}

interface Source {
  section: 'memory' | 'web';
  title: string;
  url?: string;
  memoryId?: string;
}

/**
 * Sources as they may be saved: the user's own memories that still exist, web pages over http(s).
 * Positions are kept (null for a dropped one): citation [n] still points to sources[n - 1].
 */
async function checkedSources(userId: string, sources: ChatSource[]): Promise<(Source | null)[]> {
  const ids = sources.flatMap((s) => (s.memoryId ? [s.memoryId] : []));
  const own = new Set(
    (await prisma.memory.findMany({ where: { userId, id: { in: ids } }, select: { id: true } })).map((m) => m.id),
  );
  return sources.map((s): Source | null => {
    const title = s.title.slice(0, 300);
    if (s.memoryId) return own.has(s.memoryId) ? { section: 'memory', title, memoryId: s.memoryId } : null;
    if (s.url && /^https?:\/\//i.test(s.url)) return { section: 'web', title, url: s.url };
    return null;
  });
}

const TITLE_MAX = 300;

/** Writes the answer's parts, sources and text into the answer memory (new or asked again) */
async function writeAnswer(tx: Prisma.TransactionClient, memoryId: string, question: string, content: string, sources: (Source | null)[]) {
  const { fromMemory, beyond } = splitAnswer(content);
  const data = { question, fromMemoryHtml: answerHtml(fromMemory, sources), beyondHtml: beyond ? answerHtml(beyond, sources) : null };
  await tx.answer.upsert({ where: { memoryId }, create: { memoryId, ...data }, update: data });
  await tx.answerSource.deleteMany({ where: { answerMemoryId: memoryId } });
  await tx.answerSource.createMany({
    data: sources.flatMap((s, position) =>
      s ? [{ answerMemoryId: memoryId, position, section: s.section, title: s.title, url: s.url ?? null, memoryId: s.memoryId ?? null }] : [],
    ),
  });
  // The text the card shows, search finds and the index reads: the answer, then what AI added
  const text = [answerText(fromMemory), beyond && answerText(beyond)].filter(Boolean).join('\n\n');
  await tx.memory.update({ where: { id: memoryId }, data: { title: question.slice(0, TITLE_MAX), contentText: text } });
}

export const saveAnswerSchema = z.object({ messageId: id }).strict();

/** POST /answers: a chat answer saved as an "AI answer" memory. Saved already — the same memory */
export async function saveAnswer(userId: string, input: unknown): Promise<{ id: string }> {
  const { messageId } = saveAnswerSchema.parse(input);
  const message = await prisma.chatMessage.findFirst({ where: { id: messageId, role: 'assistant', conversation: { userId } } });
  if (!message) throw notFound('Answer not found');
  if (message.savedAnswerId) return { id: message.savedAnswerId };

  // The question it answers: the user's message before it
  const asked = await prisma.chatMessage.findFirst({
    where: { conversationId: message.conversationId, role: 'user', createdAt: { lte: message.createdAt } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  const question = asked?.content.trim() || 'AI answer';
  const sources = await checkedSources(userId, toChatMessage(message).sources ?? []);

  const saved = await prisma.$transaction(async (tx) => {
    // Two clicks at once save it once
    const [locked] = await tx.$queryRaw<{ savedAnswerId: string | null }[]>`
      SELECT "savedAnswerId" FROM "chat_messages" WHERE "id" = ${message.id} FOR UPDATE`;
    if (locked?.savedAnswerId) return { id: locked.savedAnswerId, created: false };
    const memory = await tx.memory.create({ data: { userId, kind: 'answer', status: 'ready', source: 'ai', title: question.slice(0, TITLE_MAX) } });
    await writeAnswer(tx, memory.id, question, message.content, sources);
    await tx.chatMessage.update({ where: { id: message.id }, data: { savedAnswerId: memory.id } });
    return { id: memory.id, created: true };
  });
  if (saved.created) await enqueueAi(saved.id);
  return { id: saved.id };
}

/** POST /answers/:id/refresh: the saved question answered again from the memories as they are now */
export async function refreshAnswer(userId: string, memoryId: string, signal?: AbortSignal): Promise<Memory> {
  const memory = await prisma.memory.findFirst({ where: { id: memoryId, userId, kind: 'answer' }, include: { answer: true } });
  if (!memory?.answer) throw notFound('Answer not found');
  const { question } = memory.answer;
  const { content, sources } = await askAgain(userId, question, memory.id, signal);
  const checked = await checkedSources(userId, sources);
  await prisma.$transaction((tx) => writeAnswer(tx, memory.id, question, content, checked));
  await enqueueAi(memory.id);
  return (await getMemory(userId, memory.id))!;
}
