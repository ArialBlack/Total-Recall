import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { HttpError, jsonError } from '@/server/http';
import { createMcpServer } from '@/server/mcp/server';
import { LIMITS, rateLimit } from '@/server/rate-limit';
import { userForToken } from '@/server/services/api-tokens';

/**
 * /api/mcp — the MCP server (Streamable HTTP, stateless: each POST is one JSON-RPC exchange).
 * Signed in with a personal API token only: `Authorization: Bearer tr_…`, limited per token
 * like /api/v1. Connect Claude Code:
 *   claude mcp add --transport http total-recall https://<server>/api/mcp --header "Authorization: Bearer tr_…"
 */

export const dynamic = 'force-dynamic';

const unauthorized = (error: string) => jsonError(401, error, undefined, { 'WWW-Authenticate': 'Bearer realm="total-recall"' });

export async function POST(req: Request): Promise<Response> {
  const raw = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization')?.trim() ?? '')?.[1];
  if (!raw) return unauthorized('An API token is required: Authorization: Bearer tr_…');
  const found = await userForToken(raw);
  if (!found) return unauthorized('Invalid or revoked API token');
  try {
    rateLimit(`token:${found.tokenId}`, LIMITS.token);
  } catch (e) {
    if (e instanceof HttpError) return jsonError(e.status, e.message, undefined, e.headers);
    throw e;
  }

  const server = createMcpServer(found.userId);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // The answer is complete (JSON, not a stream): nothing to keep open
    void server.close();
  }
}

/** Stateless: no server-sent event stream and no sessions to end */
const notAllowed = () => jsonError(405, 'Method not allowed — POST JSON-RPC here', undefined, { Allow: 'POST' });
export const GET = notAllowed;
export const DELETE = notAllowed;
