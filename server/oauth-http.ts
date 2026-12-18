import 'server-only';
import { HttpError } from './errors';
import { OAuthError } from './services/oauth';

/**
 * HTTP for the OAuth endpoints and the MCP server. Open to any origin (CORS): MCP clients in a
 * browser (the MCP Inspector…) call them. That's safe — no cookies are read, only tokens and secrets.
 */
export const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Max-Age': '86400',
};

export const preflight = () => new Response(null, { status: 204, headers: CORS });

export const oauthJson = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store', ...headers } });

/** Metadata documents: public, may be cached a little */
export const metadataJson = (body: unknown) => Response.json(body, { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });

/** OAuth errors as `{ error, error_description }`; rate limits as 429; the rest is a logged 500 */
export function oauthErrorResponse(e: unknown): Response {
  if (e instanceof OAuthError) {
    const extra: Record<string, string> = e.status === 401 ? { 'WWW-Authenticate': 'Basic realm="total-recall"' } : {};
    return oauthJson({ error: e.code, error_description: e.message }, e.status, extra);
  }
  if (e instanceof HttpError) return oauthJson({ error: e.status === 429 ? 'slow_down' : 'invalid_request', error_description: e.message }, e.status, e.headers);
  console.error('[oauth]', e);
  return oauthJson({ error: 'server_error', error_description: 'Something went wrong on the server' }, 500);
}

/** The body of a token / revoke request: form-encoded (as OAuth says) or JSON */
export async function formParams(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get('content-type') ?? '';
  try {
    if (type.includes('application/json')) {
      const json = (await req.json()) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(json ?? {}).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
    }
    return Object.fromEntries(new URLSearchParams(await req.text()));
  } catch {
    throw new OAuthError(400, 'invalid_request', 'The request body can’t be read');
  }
}
