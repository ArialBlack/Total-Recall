import { clientIp } from '@/server/client-ip';
import { formParams, oauthErrorResponse, preflight, CORS } from '@/server/oauth-http';
import { LIMITS, rateLimit } from '@/server/rate-limit';
import { basicCredentials, revokeOAuthToken } from '@/server/services/oauth';

/** POST /api/oauth/revoke (RFC 7009) — 200 whether or not the token existed */
export async function POST(req: Request): Promise<Response> {
  try {
    rateLimit(`oauth-token:${clientIp(req.headers)}`, LIMITS.oauthToken);
    await revokeOAuthToken(await formParams(req), basicCredentials(req.headers.get('authorization')));
    return new Response(null, { status: 200, headers: CORS });
  } catch (e) {
    return oauthErrorResponse(e);
  }
}

export const OPTIONS = preflight;
