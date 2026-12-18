import { clientIp } from '@/server/client-ip';
import { oauthErrorResponse, oauthJson, preflight } from '@/server/oauth-http';
import { LIMITS, rateLimit } from '@/server/rate-limit';
import { registerClient } from '@/server/services/oauth';

/** POST /api/oauth/register — dynamic client registration (RFC 7591), open like the protocol wants it, limited per address */
export async function POST(req: Request): Promise<Response> {
  try {
    rateLimit(`oauth-register:${clientIp(req.headers)}`, LIMITS.oauthRegister);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return oauthJson({ error: 'invalid_client_metadata', error_description: 'Expected a JSON body' }, 400);
    }
    return oauthJson(await registerClient(body), 201);
  } catch (e) {
    return oauthErrorResponse(e);
  }
}

export const OPTIONS = preflight;
