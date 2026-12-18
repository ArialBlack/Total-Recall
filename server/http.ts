import 'server-only';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { LIMITS, rateLimit } from './rate-limit';
import { userForToken, type Client } from './services/api-tokens';

import { HttpError } from './errors';

export { HttpError };

export const notFound = (what = 'Not found') => new HttpError(404, what);
export const badRequest = (message: string) => new HttpError(400, message);

/** Every /api/v1 error has one shape: `{ error, issues? }` */
export function jsonError(status: number, error: string, extra?: Record<string, unknown>, headers?: Record<string, string>) {
  return Response.json({ error, ...extra }, { status, headers });
}

/** How the request was signed in: the browser session or a personal API token */
export type AuthVia = 'session' | 'token';

/** The API token a request came with: which one, and the app it belongs to */
export interface RequestToken {
  id: string;
  client?: Client;
}

type Handler<P> = (ctx: { req: Request; userId: string; via: AuthVia; token?: RequestToken; params: P }) => Promise<unknown>;

/** Turns what a handler threw into the JSON error; anything unexpected is a logged 500 */
export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return jsonError(e.status, e.message, undefined, e.headers);
  if (e instanceof z.ZodError) return jsonError(400, 'Invalid request', { issues: e.issues });
  if (e instanceof SyntaxError) return jsonError(400, 'Invalid JSON');
  console.error('[api]', e);
  return jsonError(500, 'Something went wrong on the server');
}

/**
 * REST handler for /api/v1: the signed-in user — the session cookie, or
 * `Authorization: Bearer tr_…` (a personal API token, limited per token).
 * `sessionOnly` — tokens can't call it (managing the tokens themselves).
 * JSON out; errors as `{ error }` with 400 / 401 / 403 / 404 / 429 / 500.
 */
export function route<P = Record<string, never>>(handler: Handler<P>, opts: { sessionOnly?: boolean } = {}) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      const header = req.headers.get('authorization');
      let userId: string | undefined;
      let via: AuthVia = 'session';
      let token: RequestToken | undefined;
      if (header) {
        const raw = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1];
        const found = raw ? await userForToken(raw) : null;
        if (!found) return jsonError(401, 'Invalid or revoked API token');
        // Issued to an MCP client over OAuth: its audience is /api/mcp, not the REST API
        if (found.oauth) return jsonError(403, 'This token works with MCP only');
        if (opts.sessionOnly) return jsonError(403, 'API tokens can’t do this — sign in on the website');
        rateLimit(`token:${found.tokenId}`, LIMITS.token);
        userId = found.userId;
        via = 'token';
        token = { id: found.tokenId, client: found.client };
      } else {
        userId = (await auth())?.user?.id;
      }
      if (!userId) return jsonError(401, 'Unauthorized');
      const out = await handler({ req, userId, via, token, params: await ctx.params });
      if (out instanceof Response) return out;
      return out === undefined ? new Response(null, { status: 204 }) : Response.json(out);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** A file from a multipart request */
export interface Upload {
  name: string;
  data: Buffer;
}

/** Largest request body we read into memory (a batch of photos) */
export const MAX_BODY_BYTES = 100 * 1024 * 1024;

/**
 * Body of a create / upload request: JSON, or multipart with a `data` field (JSON)
 * and `files` (one or more files).
 */
export async function readBody(req: Request): Promise<{ data: unknown; files: Upload[] }> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new HttpError(413, 'Too much at once — up to 100 MB');
  const type = req.headers.get('content-type') ?? '';
  if (!type.startsWith('multipart/form-data')) return { data: await req.json(), files: [] };
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest('Invalid form data');
  }
  const raw = form.get('data');
  const data: unknown = typeof raw === 'string' && raw ? JSON.parse(raw) : {};
  const files = await Promise.all(
    form
      .getAll('files')
      .filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f)
      .map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })),
  );
  return { data, files };
}
