import 'server-only';
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import type { AppData } from '@/ui/layout/AppFrame';
import type { User } from '@/ui/types';
import { listCollections } from './collections';
import { listContacts } from './contacts';
import { recentMemories } from './memories';
import { getSettings } from './settings';
import { todoCounts } from './todos';

/**
 * Data every screen's frame needs: the user, the sidebar collections, recent
 * memories for ⌘K, contacts, the to-do counters and the saved time zone.
 */
export const getAppData = cache(async (userId: string): Promise<AppData> => {
  const settings = await getSettings(userId);
  const [user, collections, recent, contacts, todos] = await Promise.all([
    getUser(userId),
    listCollections(userId),
    recentMemories(userId),
    listContacts(userId),
    todoCounts(userId, settings.timezone),
  ]);
  return { user, collections, recent, contacts, openTodos: todos.open, overdueTodos: todos.overdue, timezone: settings.timezone };
});

async function getUser(userId: string): Promise<User> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, email: true, image: true },
  });
  const email = u.email ?? '';
  return { name: u.name?.trim() || email.split('@')[0] || 'You', email, avatar: u.image ?? undefined };
}
