import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { HttpError } from '@/server/http';
import { createMcpServer } from '@/server/mcp/server';
import { CORS, preflight } from '@/server/oauth-http';
import { LIMITS, rateLimit } from '@/server/rate-limit';
import { userForToken } from '@/server/services/api-tokens';
import { publicOrigin, resourceMetadataUrl } from '@/server/services/oauth';

/**
 * /api/mcp — the MCP server (Streamable HTTP, stateless: each POST is one JSON-RPC exchange).
 * `Authorization: Bearer tr_…`: a personal API token (Claude Code:
 *   claude mcp add --transport http total-recall https://<server>/api/mcp --header "Authorization: Bearer tr_…")
 * or an OAuth access token (claude.ai custom connectors: they find /oauth/* through the 401 below).
 * Limited per token like /api/v1.
 */

export const dynamic = 'force-dynamic';

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...CORS, ...headers } });

/** RFC 9728 / MCP: the 401 tells the client where the resource's metadata (and so the sign-in) is */
function unauthorized(req: Request, error: string, invalidToken: boolean) {
  const params = [`realm="total-recall"`, `resource_metadata="${resourceMetadataUrl(publicOrigin(req))}"`];
  if (invalidToken) params.push('error="invalid_token"', `error_description="${error}"`);
  return json({ error }, 401, { 'WWW-Authenticate': `Bearer ${params.join(', ')}` });
}

export async function POST(req: Request): Promise<Response> {
  const raw = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization')?.trim() ?? '')?.[1];
  if (!raw) return unauthorized(req, 'Sign in: an API token or OAuth is required', false);
  const found = await userForToken(raw);
  if (!found) return unauthorized(req, 'Invalid, expired or revoked token', true);
  try {
    rateLimit(`token:${found.tokenId}`, LIMITS.token);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status, e.headers);
    throw e;
  }

  const server = createMcpServer(found.userId);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const res = await transport.handleRequest(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } finally {
    // The answer is complete (JSON, not a stream): nothing to keep open
    void server.close();
  }
}

/** Stateless: no server-sent event stream and no sessions to end */
const notAllowed = () => json({ error: 'Method not allowed — POST JSON-RPC here' }, 405, { Allow: 'POST' });
export const GET = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = preflight;
