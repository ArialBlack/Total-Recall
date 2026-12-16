import { route } from '@/server/http';
import { revokeToken } from '@/server/services/api-tokens';

/** DELETE /api/v1/tokens/:id → 204: the token stops working at once */
export const DELETE = route<{ id: string }>(async ({ userId, params }) => revokeToken(userId, params.id), { sessionOnly: true });
