import { route } from '@/server/http';
import { getSettings } from '@/server/services/settings';
import { listTodos, todoCounts, todoQuerySchema } from '@/server/services/todos';

/**
 * GET /api/v1/todos?done=true&verb=watch&contactId=…
 * → { open, done (the latest 100 with done=true), doneTotal, counts: { open, overdue } }
 */
export const GET = route(async ({ req, userId }) => {
  const query = todoQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const { timezone } = await getSettings(userId);
  const [list, counts] = await Promise.all([listTodos(userId, query), todoCounts(userId, timezone)]);
  return { ...list, counts };
});
