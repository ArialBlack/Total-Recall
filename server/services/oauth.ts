import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { FetchError, safeFetch } from '../fetch';
import { hashToken, newTokenValue, tokenPrefix } from './api-tokens';

/**
 * OAuth 2.1 for the MCP server, so claude.ai (and other MCP clients) can connect as a custom connector:
 *  - discovery: protected resource metadata (RFC 9728) → authorization server metadata (RFC 8414);
 *  - the client: registered by itself (RFC 7591, public or with a secret) or known by the URL of its
 *    metadata document (CIMD: the client_id is that https URL, the document is read and cached);
 *  - /oauth/authorize: the person signs in as usual and allows the app; a one-time code (10 minutes)
 *    goes to the app's registered redirect URI; PKCE S256 is required;
 *  - /api/oauth/token: the code (+ verifier) → an access token (1 hour) and a refresh token
 *    (90 days, rotated on every use). Tokens are rows of api_tokens: they show in Settings and are
 *    revoked there; an OAuth token works on /api/mcp only.
 * Only sha256 hashes of codes, secrets and tokens are stored.
 */

export const SCOPE = 'memories';
export const CODE_TTL_MS = 10 * 60_000;
export const ACCESS_TTL_SEC = 3600;
export const REFRESH_TTL_MS = 90 * 24 * 3600_000;
/** A CIMD document is read again after this long */
const CIMD_TTL_MS = 24 * 3600_000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('base64url');

/* ───────────── Addresses ───────────── */

/** The app's public address: AUTH_URL (set on every deployment), else the request's own */
export function publicOrigin(req?: Request): string {
  const env = process.env.AUTH_URL || process.env.NEXTAUTH_URL;
  if (env) return new URL(env).origin;
  if (req) return new URL(req.url).origin;
  throw new Error('AUTH_URL is not set');
}

export const mcpResource = (origin: string) => `${origin}/api/mcp`;
export const resourceMetadataUrl = (origin: string) => `${origin}/.well-known/oauth-protected-resource/api/mcp`;

/** RFC 9728: what protects /api/mcp */
export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResource(origin),
    authorization_servers: [origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Total Recall',
  };
}

/** RFC 8414: the authorization server */
export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    scopes_supported: [SCOPE],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/** A resource the client may ask for: the MCP endpoint (or the whole server) */
function isOurResource(resource: string, origin: string) {
  const r = resource.replace(/\/+$/, '');
  return r === mcpResource(origin) || r === origin;
}

/* ───────────── Errors ───────────── */

/** An OAuth error answer: `{ error, error_description }` (RFC 6749 §5.2) */
export class OAuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    description: string,
  ) {
    super(description);
  }
}

const invalidClientMetadata = (d: string) => new OAuthError(400, 'invalid_client_metadata', d);
const invalidRedirect = (d: string) => new OAuthError(400, 'invalid_redirect_uri', d);
const invalidGrant = () => new OAuthError(400, 'invalid_grant', 'The code or refresh token is invalid, expired or was already used');
const invalidClient = () => new OAuthError(401, 'invalid_client', 'Unknown client or wrong client secret');

/* ───────────── Clients ───────────── */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const FORBIDDEN_SCHEMES = new Set(['javascript:', 'data:', 'file:', 'vbscript:', 'about:', 'blob:', 'ftp:', 'ws:', 'wss:']);

/** https, http on this machine (native apps, RFC 8252) or an app's own scheme; never a fragment */
function checkRedirectUri(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw invalidRedirect(`Not a valid URL: ${raw}`);
  }
  if (url.hash) throw invalidRedirect('A redirect URI can’t have a fragment');
  if (FORBIDDEN_SCHEMES.has(url.protocol)) throw invalidRedirect(`Not allowed: ${url.protocol}`);
  if (url.protocol === 'http:' && !LOOPBACK.has(url.hostname)) throw invalidRedirect('http is allowed for localhost only — use https');
  return raw;
}

/**
 * The requested redirect URI is one the client registered. A loopback one (Claude Code, other
 * desktop apps) matches on any port: the app listens on whatever port is free (RFC 8252 §7.3).
 */
function redirectAllowed(registered: string[], requested: string) {
  if (registered.includes(requested)) return true;
  let req: URL;
  try {
    req = new URL(requested);
  } catch {
    return false;
  }
  if (req.protocol !== 'http:' || !LOOPBACK.has(req.hostname)) return false;
  return registered.some((r) => {
    try {
      const u = new URL(r);
      return u.protocol === 'http:' && u.hostname === req.hostname && u.pathname === req.pathname && u.search === req.search;
    } catch {
      return false;
    }
  });
}

const cleanName = (s: string | undefined, fallback: string) =>
  (s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60) || fallback;

export const registerSchema = z
  .object({
    redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
    client_name: z.string().max(200).optional(),
    token_endpoint_auth_method: z.enum(['none', 'client_secret_post', 'client_secret_basic']).optional(),
    grant_types: z.array(z.string().max(100)).max(10).optional(),
    response_types: z.array(z.string().max(100)).max(10).optional(),
  })
  .loose();

/** RFC 7591: a client registers itself. With a secret unless it asks for `none` (a public client) */
export async function registerClient(input: unknown) {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) throw invalidClientMetadata(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const d = parsed.data;
  const redirectUris = d.redirect_uris.map(checkRedirectUri);
  const grants = d.grant_types ?? ['authorization_code'];
  if (grants.some((g) => g !== 'authorization_code' && g !== 'refresh_token')) throw invalidClientMetadata('Supported grant types: authorization_code, refresh_token');
  if ((d.response_types ?? ['code']).some((r) => r !== 'code')) throw invalidClientMetadata('Supported response type: code');

  // RFC 7591: without a method the client expects client_secret_basic
  const method = d.token_endpoint_auth_method ?? 'client_secret_basic';
  const secret = method === 'none' ? undefined : `trs_${randomBytes(32).toString('base64url')}`;
  const clientId = `trc_${randomBytes(18).toString('base64url')}`;
  const name = cleanName(d.client_name, 'An MCP app');
  const row = await prisma.oAuthClient.create({
    data: { clientId, name, redirectUris, secretHash: secret ? sha256(secret) : null },
  });
  return {
    client_id: clientId,
    ...(secret && { client_secret: secret, client_secret_expires_at: 0 }),
    client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
    client_name: name,
    redirect_uris: redirectUris,
    token_endpoint_auth_method: method,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  };
}

type ClientRow = { id: string; clientId: string; name: string; redirectUris: string[]; secretHash: string | null; fetchedAt: Date | null };

/** A CIMD client_id: an https URL with a path (http only for the test fixture site) */
function cimdUrl(clientId: string): URL | null {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return null;
  }
  if (url.pathname === '/' || url.hash || url.username || url.password) return null;
  if (url.protocol === 'https:') return url;
  const allowed = (process.env.FETCH_ALLOW_PRIVATE ?? '').split(',').map((s) => s.trim());
  return url.protocol === 'http:' && allowed.includes(url.host) ? url : null;
}

const cimdSchema = z
  .object({
    client_id: z.string(),
    client_name: z.string().max(200).optional(),
    redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
    token_endpoint_auth_method: z.literal('none').optional(),
  })
  .loose();

async function fetchCimd(url: URL): Promise<{ name: string; redirectUris: string[] }> {
  const res = await safeFetch(url.toString(), { accept: 'application/json', maxBytes: 64 * 1024, timeoutMs: 8000 });
  let doc: z.infer<typeof cimdSchema>;
  try {
    doc = cimdSchema.parse(JSON.parse(res.body.toString('utf8')));
  } catch {
    throw new Error('The client’s metadata document isn’t valid');
  }
  if (doc.client_id !== url.toString()) throw new Error('The client’s metadata document is for another client_id');
  return { name: cleanName(doc.client_name, url.hostname), redirectUris: doc.redirect_uris.map(checkRedirectUri) };
}

/** A client by its client_id: registered, or read from its metadata document (CIMD); null — unknown */
export async function findClient(clientId: string): Promise<ClientRow | null> {
  const row = await prisma.oAuthClient.findUnique({ where: { clientId } });
  const url = cimdUrl(clientId);
  if (!url) return row;
  if (row?.fetchedAt && Date.now() - row.fetchedAt.getTime() < CIMD_TTL_MS) return row;
  try {
    const doc = await fetchCimd(url);
    const data = { name: doc.name, redirectUris: doc.redirectUris, fetchedAt: new Date() };
    return await prisma.oAuthClient.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
  } catch (e) {
    console.error('[oauth] client metadata', clientId, e instanceof FetchError || e instanceof Error ? e.message : e);
    // The site is down: the copy read before still works
    return row;
  }
}

/* ───────────── Authorization ───────────── */

export interface AuthorizeRequest {
  client: { id: string; name: string; clientId: string };
  redirectUri: string;
  challenge: string;
  state?: string;
}

export type ParsedAuthorize =
  | { kind: 'ok'; request: AuthorizeRequest }
  /** Can't go back to the app safely (unknown app, unregistered redirect URI): say so on the page */
  | { kind: 'invalid'; message: string }
  /** The app's request is wrong: back to it with an error */
  | { kind: 'redirect'; to: string };

function back(redirectUri: string, origin: string, params: Record<string, string | undefined>) {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries({ ...params, iss: origin })) if (v !== undefined) url.searchParams.set(k, v);
  return url.toString();
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The query of /oauth/authorize (or the form that repeats it) */
export async function parseAuthorize(query: Record<string, string | string[] | undefined>, origin: string): Promise<ParsedAuthorize> {
  const q = Object.fromEntries(Object.entries(query).map(([k, v]) => [k, one(v)?.slice(0, 2000)]));
  if (!q.client_id) return { kind: 'invalid', message: 'The app didn’t say who it is (no client_id).' };
  const client = await findClient(q.client_id);
  if (!client) return { kind: 'invalid', message: 'This app isn’t registered here. Try connecting it again.' };
  const redirectUri = q.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (!redirectUri || !redirectAllowed(client.redirectUris, redirectUri)) {
    return { kind: 'invalid', message: 'The app asked to send you to an address it didn’t register.' };
  }
  const fail = (error: string, description: string) => ({ kind: 'redirect' as const, to: back(redirectUri, origin, { error, error_description: description, state: q.state }) });
  if (q.response_type !== 'code') return fail('unsupported_response_type', 'Only response_type=code is supported');
  if (q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge ?? '')) {
    return fail('invalid_request', 'PKCE with code_challenge_method=S256 is required');
  }
  if (q.resource && !isOurResource(q.resource, origin)) return fail('invalid_target', `Unknown resource: ${q.resource}`);
  return {
    kind: 'ok',
    request: { client: { id: client.id, name: client.name, clientId: client.clientId }, redirectUri, challenge: q.code_challenge!, state: q.state },
  };
}

/** "Deny": back to the app */
export const deniedRedirect = (r: AuthorizeRequest, origin: string) =>
  back(r.redirectUri, origin, { error: 'access_denied', error_description: 'The user didn’t allow access', state: r.state });

/** "Allow": a one-time code for the signed-in user; returns where to send the browser */
export async function createAuthCode(userId: string, r: AuthorizeRequest, origin: string): Promise<string> {
  const code = randomBytes(32).toString('base64url');
  await prisma.$transaction([
    prisma.oAuthCode.deleteMany({ where: { userId, OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { not: null } }] } }),
    prisma.oAuthCode.create({
      data: {
        userId,
        clientId: r.client.id,
        codeHash: sha256(code),
        redirectUri: r.redirectUri,
        challenge: r.challenge,
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    }),
  ]);
  return back(r.redirectUri, origin, { code, state: r.state });
}

/* ───────────── Tokens ───────────── */

export interface ClientCredentials {
  clientId?: string;
  secret?: string;
}

/** client_secret_basic: `Authorization: Basic base64(urlencoded id : urlencoded secret)` */
export function basicCredentials(header: string | null): ClientCredentials {
  const raw = /^Basic\s+(\S+)$/i.exec(header?.trim() ?? '')?.[1];
  if (!raw) return {};
  const decoded = Buffer.from(raw, 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 0) return {};
  try {
    return { clientId: decodeURIComponent(decoded.slice(0, i)), secret: decodeURIComponent(decoded.slice(i + 1)) };
  } catch {
    return {};
  }
}

const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The calling client: a public one by its id, a confidential one only with its secret */
async function authenticate(creds: ClientCredentials): Promise<ClientRow> {
  if (!creds.clientId) throw invalidClient();
  const client = await prisma.oAuthClient.findUnique({ where: { clientId: creds.clientId } });
  if (!client) throw invalidClient();
  if (client.secretHash && !(creds.secret && sameHash(sha256(creds.secret), client.secretHash))) throw invalidClient();
  return client;
}

function tokenPair() {
  const access = newTokenValue();
  const refresh = `trr_${randomBytes(32).toString('base64url')}`;
  const now = Date.now();
  return {
    access,
    refresh,
    data: {
      tokenHash: hashToken(access),
      prefix: tokenPrefix(access),
      expiresAt: new Date(now + ACCESS_TTL_SEC * 1000),
      refreshHash: hashToken(refresh),
      refreshExpiresAt: new Date(now + REFRESH_TTL_MS),
    },
  };
}

const tokenResponse = (p: { access: string; refresh: string }) => ({
  access_token: p.access,
  token_type: 'Bearer',
  expires_in: ACCESS_TTL_SEC,
  refresh_token: p.refresh,
  scope: SCOPE,
});

const param = (p: Record<string, string>, k: string) => (p[k] ? p[k].slice(0, 4000) : undefined);

/** POST /api/oauth/token: `authorization_code` or `refresh_token` */
export async function issueTokens(p: Record<string, string>, basic: ClientCredentials, origin: string) {
  const client = await authenticate({ clientId: basic.clientId ?? param(p, 'client_id'), secret: basic.secret ?? param(p, 'client_secret') });
  const resource = param(p, 'resource');
  if (resource && !isOurResource(resource, origin)) throw new OAuthError(400, 'invalid_target', `Unknown resource: ${resource}`);

  switch (p.grant_type) {
    case 'authorization_code': {
      const code = param(p, 'code');
      const verifier = param(p, 'code_verifier');
      if (!code || !verifier) throw new OAuthError(400, 'invalid_request', 'code and code_verifier are required');
      const row = await prisma.oAuthCode.findUnique({ where: { codeHash: sha256(code) } });
      if (!row || row.clientId !== client.id) throw invalidGrant();
      // Used up at once, whatever comes next: two requests with one code can't both get tokens
      const { count } = await prisma.oAuthCode.updateMany({
        where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (!count) throw invalidGrant();
      if (sha256(verifier) !== row.challenge) throw invalidGrant();
      const redirectUri = param(p, 'redirect_uri');
      if (redirectUri && redirectUri !== row.redirectUri) throw invalidGrant();

      const pair = tokenPair();
      await prisma.$transaction([
        // Connecting the same app again replaces its old connection
        prisma.apiToken.updateMany({ where: { userId: row.userId, oauthClientId: client.id, revokedAt: null }, data: { revokedAt: new Date() } }),
        prisma.apiToken.create({ data: { userId: row.userId, name: client.name, oauthClientId: client.id, ...pair.data } }),
      ]);
      return tokenResponse(pair);
    }
    case 'refresh_token': {
      const refresh = param(p, 'refresh_token');
      if (!refresh) throw new OAuthError(400, 'invalid_request', 'refresh_token is required');
      const now = new Date();
      const where = { refreshHash: hashToken(refresh), oauthClientId: client.id, revokedAt: null, refreshExpiresAt: { gt: now } };
      const pair = tokenPair();
      // Rotation: the old refresh token stops working the moment the new one exists
      const { count } = await prisma.apiToken.updateMany({ where, data: pair.data });
      if (!count) throw invalidGrant();
      return tokenResponse(pair);
    }
    default:
      throw new OAuthError(400, 'unsupported_grant_type', 'Supported: authorization_code, refresh_token');
  }
}

/** POST /api/oauth/revoke (RFC 7009): an access or refresh token of this client stops working */
export async function revokeOAuthToken(p: Record<string, string>, basic: ClientCredentials) {
  const client = await authenticate({ clientId: basic.clientId ?? param(p, 'client_id'), secret: basic.secret ?? param(p, 'client_secret') });
  const token = param(p, 'token');
  if (!token) return;
  const h = hashToken(token);
  await prisma.apiToken.updateMany({
    where: { oauthClientId: client.id, revokedAt: null, OR: [{ tokenHash: h }, { refreshHash: h }] },
    data: { revokedAt: new Date() },
  });
}
