import { route } from '@/server/http';
import { calendarQuerySchema, todoCalendar } from '@/server/services/todos';

/** GET /api/v1/todos/calendar?from=2026-12-01&to=2027-01-11 → Memory[] with a deadline in those days (done too) */
export const GET = route(async ({ req, userId }) =>
  todoCalendar(userId, calendarQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))),
);
