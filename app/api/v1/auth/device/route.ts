import { clientIp } from '@/server/client-ip';
import { errorResponse } from '@/server/http';
import { LIMITS, rateLimit } from '@/server/rate-limit';
import { exchangeDeviceCode } from '@/server/services/device-auth';

/**
 * POST /api/v1/auth/device { code, verifier } → 201 { token, item, user: { email, name } }
 * The Android app trades the one-time code from /connect for its API token. No session or token:
 * the code and the PKCE verifier are the proof. 400 — the code is unknown, used, expired or the
 * verifier doesn't match.
 */
export async function POST(req: Request) {
  try {
    rateLimit(`device-exchange:${clientIp(req.headers)}`, LIMITS.deviceExchange);
    return Response.json(await exchangeDeviceCode(await req.json()), { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return errorResponse(e);
  }
}
