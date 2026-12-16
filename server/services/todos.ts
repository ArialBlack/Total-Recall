import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Memory, TodoCounts, TodoList } from '@/ui/types';
import { badRequest } from '../http';
import { memoryInclude, toMemoryView } from './memory-view';
import { id, verbs } from './memories';
import { todayIn } from './settings';

/** How many finished to-dos come along: the latest ones, the list shows them folded */
export const DONE_LIMIT = 100;
/** A safety cap; a to-do list is read whole */
const OPEN_LIMIT = 1000;

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const day = z.iso.date();

export const todoQuerySchema = z
  .object({ done: bool.optional(), verb: z.enum(verbs).optional(), contactId: id.optional() })
  .strict();

export const calendarQuerySchema = z.object({ from: day, to: day }).strict();

/** A deadline column value (`@db.Date`) for a calendar day */
const dbDay = (d: string) => new Date(`${d}T00:00:00.000Z`);

function where(userId: string, q: { verb?: (typeof verbs)[number]; contactId?: string }): Prisma.MemoryWhereInput {
  return {
    userId,
    todoVerb: q.verb ?? { not: null },
    ...(q.contactId ? { contacts: { some: { contactId: q.contactId } } } : {}),
  };
}

/**
 * The to-do list: every open to-do (deadline first, the closest on top; then the newest without one)
 * and, with `done`, the latest finished ones. Groups (Overdue, Today…) are the client's: it knows the clock.
 */
export async function listTodos(userId: string, q: z.infer<typeof todoQuerySchema> = {}): Promise<TodoList> {
  const base = where(userId, q);
  const [open, done, doneTotal] = await Promise.all([
    prisma.memory.findMany({
      where: { ...base, todoDone: false },
      include: memoryInclude,
      orderBy: [{ todoDue: { sort: 'asc', nulls: 'last' } }, { todoDueTime: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }, { id: 'desc' }],
      take: OPEN_LIMIT,
    }),
    q.done
      ? prisma.memory.findMany({
          where: { ...base, todoDone: true },
          include: memoryInclude,
          orderBy: [{ todoDoneAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
          take: DONE_LIMIT,
        })
      : [],
    prisma.memory.count({ where: { ...base, todoDone: true } }),
  ]);
  return { open: open.map((m) => toMemoryView(m)), done: done.map((m) => toMemoryView(m)), doneTotal };
}

/** To-dos with a deadline between two days (both included), finished ones too — a calendar month */
export async function todoCalendar(userId: string, q: z.infer<typeof calendarQuerySchema>): Promise<Memory[]> {
  if (q.from > q.to) throw badRequest('`from` is after `to`');
  if ((+dbDay(q.to) - +dbDay(q.from)) / 86_400_000 > 62) throw badRequest('At most 62 days at a time');
  const rows = await prisma.memory.findMany({
    where: { ...where(userId, {}), todoDue: { gte: dbDay(q.from), lte: dbDay(q.to) } },
    include: memoryInclude,
    orderBy: [{ todoDue: 'asc' }, { todoDueTime: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
    take: OPEN_LIMIT,
  });
  return rows.map((m) => toMemoryView(m));
}

/** For the navigation: open to-dos, and how many are past their day in the user's zone */
export async function todoCounts(userId: string, timezone?: string): Promise<TodoCounts> {
  const open = { userId, todoVerb: { not: null }, todoDone: false } satisfies Prisma.MemoryWhereInput;
  const [all, overdue] = await Promise.all([
    prisma.memory.count({ where: open }),
    prisma.memory.count({ where: { ...open, todoDue: { lt: dbDay(todayIn(timezone).day) } } }),
  ]);
  return { open: all, overdue };
}
