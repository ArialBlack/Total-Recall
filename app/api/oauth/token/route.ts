import { clientIp } from '@/server/client-ip';
import { formParams, oauthErrorResponse, oauthJson, preflight } from '@/server/oauth-http';
import { LIMITS, rateLimit } from '@/server/rate-limit';
import { basicCredentials, issueTokens, publicOrigin } from '@/server/services/oauth';

/** POST /api/oauth/token — grant_type=authorization_code (with the PKCE verifier) or refresh_token */
export async function POST(req: Request): Promise<Response> {
  try {
    rateLimit(`oauth-token:${clientIp(req.headers)}`, LIMITS.oauthToken);
    const params = await formParams(req);
    return oauthJson(await issueTokens(params, basicCredentials(req.headers.get('authorization')), publicOrigin(req)));
  } catch (e) {
    return oauthErrorResponse(e);
  }
}

export const OPTIONS = preflight;
