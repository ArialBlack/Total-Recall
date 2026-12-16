import { route } from '@/server/http';
import { createToken, listTokens } from '@/server/services/api-tokens';

/** GET /api/v1/tokens → ApiTokenItem[] (active ones). Session only: a token can't list tokens. */
export const GET = route(async ({ userId }) => listTokens(userId), { sessionOnly: true });

/** POST /api/v1/tokens { name } → 201 { token, item }: the token is shown this once */
export const POST = route(
  async ({ req, userId }) => Response.json(await createToken(userId, await req.json()), { status: 201 }),
  { sessionOnly: true },
);
