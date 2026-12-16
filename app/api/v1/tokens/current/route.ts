import { badRequest, route } from '@/server/http';
import { revokeToken } from '@/server/services/api-tokens';

/** DELETE /api/v1/tokens/current → 204: the token the request came with revokes itself (an app signing out) */
export const DELETE = route(async ({ userId, token }) => {
  if (!token) throw badRequest('Only an API token can sign itself out');
  await revokeToken(userId, token.id);
});
