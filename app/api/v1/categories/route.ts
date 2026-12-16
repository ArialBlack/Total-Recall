import { route } from '@/server/http';
import { listCategories } from '@/server/services/categories';

/** GET /api/v1/categories → string[] (the standard categories plus the user's own, sorted) */
export const GET = route(async ({ userId }) => listCategories(userId));
