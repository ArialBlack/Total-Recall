import { createHash, randomBytes } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { createUser, db, seedMemory, signIn, type TestUser } from './helpers';
import { E2E_BASE_URL } from './env';

/**
 * OAuth for the MCP server — how claude.ai connects a custom connector: discovery from the 401,
 * registration (RFC 7591) or a metadata document (CIMD), the person allows access, PKCE, tokens.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.afterAll(async () => {
  await db().$disconnect();
});

const MCP = `${E2E_BASE_URL}/api/mcp`;
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const APP_CALLBACK = 'https://app.example/callback';

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

/** The app's callback answers in the test: the browser lands there and we read the code */
async function catchCallbacks(page: Page) {
  for (const host of ['https://claude.ai/**', 'https://app.example/**']) {
    await page.route(host, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'back in the app' }));
  }
}

/** Opens the consent page, presses Allow (or Deny) and returns where the browser was sent */
async function decide(page: Page, url: string, button: 'Allow' | 'Deny' = 'Allow') {
  await page.goto(url);
  await expect(page.getByRole('heading', { name: /^Allow .+\?$/ })).toBeVisible();
  const back = page.waitForURL((u) => u.origin !== new URL(E2E_BASE_URL).origin);
  await page.getByRole(button === 'Allow' ? 'button' : 'link', { name: button, exact: true }).click();
  await back;
  return new URL(page.url());
}

function authorizeUrl(params: Record<string, string>) {
  return `/oauth/authorize?${new URLSearchParams({ response_type: 'code', code_challenge_method: 'S256', resource: MCP, ...params })}`;
}

async function registerPublic(request: import('@playwright/test').APIRequestContext, name = 'Test app') {
  const res = await request.post('/api/oauth/register', {
    data: { client_name: name, redirect_uris: [APP_CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { client_id: string; client_secret?: string };
}

const token = (request: import('@playwright/test').APIRequestContext, form: Record<string, string>) => request.post('/api/oauth/token', { form });

async function mcpClient(accessToken: string) {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP), { requestInit: { headers: { Authorization: `Bearer ${accessToken}` } } }));
  return client;
}

/** What claude.ai keeps for a connector, the way the MCP SDK asks a client to */
class ConnectorProvider implements OAuthClientProvider {
  info?: OAuthClientInformationMixed;
  saved?: OAuthTokens;
  verifier = '';
  authUrl?: URL;
  get redirectUrl() {
    return CLAUDE_CALLBACK;
  }
  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Claude',
      redirect_uris: [CLAUDE_CALLBACK],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_post',
    };
  }
  clientInformation() {
    return this.info;
  }
  saveClientInformation(info: OAuthClientInformationMixed) {
    this.info = info;
  }
  tokens() {
    return this.saved;
  }
  saveTokens(tokens: OAuthTokens) {
    this.saved = tokens;
  }
  redirectToAuthorization(url: URL) {
    this.authUrl = url;
  }
  saveCodeVerifier(v: string) {
    this.verifier = v;
  }
  codeVerifier() {
    return this.verifier;
  }
}

test('discovery: the 401 of /api/mcp leads to the resource and the authorization server', async ({ request }) => {
  const res = await request.post('/api/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  expect(res.status()).toBe(401);
  expect(res.headers()['access-control-allow-origin']).toBe('*');
  const header = res.headers()['www-authenticate'];
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(header)?.[1];
  expect(metadataUrl).toBe(`${E2E_BASE_URL}/.well-known/oauth-protected-resource/api/mcp`);

  // Public, never sent to /login
  for (const path of ['/.well-known/oauth-protected-resource/api/mcp', '/.well-known/oauth-protected-resource']) {
    const prm = await request.get(path, { maxRedirects: 0 });
    expect(prm.status()).toBe(200);
    expect(await prm.json()).toMatchObject({ resource: MCP, authorization_servers: [E2E_BASE_URL], scopes_supported: ['memories'] });
  }
  const as = await request.get('/.well-known/oauth-authorization-server', { maxRedirects: 0 });
  expect(as.status()).toBe(200);
  expect(await as.json()).toMatchObject({
    issuer: E2E_BASE_URL,
    authorization_endpoint: `${E2E_BASE_URL}/oauth/authorize`,
    token_endpoint: `${E2E_BASE_URL}/api/oauth/token`,
    registration_endpoint: `${E2E_BASE_URL}/api/oauth/register`,
    code_challenge_methods_supported: ['S256'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    client_id_metadata_document_supported: true,
  });
});

test('claude.ai’s way: register, allow on the consent page, then the tools work; revoking in Settings ends it', async ({ page }) => {
  const user = await createUser();
  await seedMemory(user.id, { title: 'Reached from claude.ai' });
  await catchCallbacks(page);
  await signIn(page, user, '/');

  // 1. The client meets the 401, discovers, registers and wants the person to allow it
  const provider = new ConnectorProvider();
  const first = new Client({ name: 'claude-ai', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(MCP), { authProvider: provider });
  await expect(first.connect(transport)).rejects.toThrow(UnauthorizedError);
  expect(provider.info?.client_id).toMatch(/^trc_/);
  expect(provider.authUrl?.toString()).toContain(`${E2E_BASE_URL}/oauth/authorize?`);
  expect(provider.authUrl?.searchParams.get('resource')).toBe(MCP);

  // 2. The consent page names the app and where it goes back to
  await page.goto(provider.authUrl!.toString());
  await expect(page.getByRole('heading', { name: 'Allow Claude?' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'App' })).toContainText('claude.ai');
  await expect(page.getByRole('group', { name: 'App' })).toContainText(user.email);
  const back = page.waitForURL((u) => u.toString().startsWith(CLAUDE_CALLBACK));
  await page.getByRole('button', { name: 'Allow' }).click();
  await back;
  const callback = new URL(page.url());
  expect(callback.searchParams.get('iss')).toBe(E2E_BASE_URL);
  expect(callback.searchParams.get('state')).toBe(provider.authUrl!.searchParams.get('state'));

  // 3. The code becomes tokens; connecting again works
  await transport.finishAuth(callback.searchParams.get('code')!);
  expect(provider.saved).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'memories' });
  expect(provider.saved?.refresh_token).toMatch(/^trr_/);
  const client = new Client({ name: 'claude-ai', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP), { authProvider: provider }));
  const res = (await client.callTool({ name: 'list_memories', arguments: {} })) as { content: { text: string }[] };
  expect(JSON.parse(res.content[0].text).items.map((m: { title: string }) => m.title)).toEqual(['Reached from claude.ai']);

  // 4. Settings: the connection is listed and the Claude card says Connected
  await page.goto('/settings');
  const integrations = page.locator('#settings-integrations');
  await expect(integrations.getByTestId('connector-url')).toHaveText(MCP);
  await expect(integrations.getByRole('group', { name: 'Claude', exact: true }).getByText('Connected', { exact: true })).toBeVisible();
  const list = integrations.getByRole('list', { name: 'API tokens' });
  await expect(list.getByRole('listitem').filter({ hasText: 'Claude' }).getByLabel('Connected app')).toBeVisible();

  // 5. Revoked there: the access token and the refresh token stop working
  await list.getByRole('button', { name: 'Revoke Claude' }).click();
  await page.getByRole('dialog', { name: 'Revoke “Claude”?' }).getByRole('button', { name: 'Revoke' }).click();
  await expect(list).toHaveCount(0);
  const after = await page.request.post('/api/mcp', {
    headers: { Authorization: `Bearer ${provider.saved!.access_token}` },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  });
  expect(after.status()).toBe(401);
  const refreshed = await token(page.request, {
    grant_type: 'refresh_token',
    refresh_token: provider.saved!.refresh_token!,
    client_id: provider.info!.client_id,
    client_secret: (provider.info as { client_secret?: string }).client_secret!,
  });
  expect(refreshed.status()).toBe(400);
  expect((await refreshed.json()).error).toBe('invalid_grant');
});

test('codes are single-use and need the verifier; refresh tokens rotate; the token is for MCP only', async ({ page, request }) => {
  const user = await createUser();
  await catchCallbacks(page);
  await signIn(page, user, '/');
  const app = await registerPublic(request);
  const { verifier, challenge } = pkce();

  const callback = await decide(page, authorizeUrl({ client_id: app.client_id, redirect_uri: APP_CALLBACK, code_challenge: challenge, state: 'xyz-state-1' }));
  expect(callback.origin + callback.pathname).toBe(APP_CALLBACK);
  expect(callback.searchParams.get('state')).toBe('xyz-state-1');
  const code = callback.searchParams.get('code')!;

  // A wrong verifier uses the code up
  const wrong = await token(request, { grant_type: 'authorization_code', code, code_verifier: pkce().verifier, client_id: app.client_id, redirect_uri: APP_CALLBACK });
  expect(wrong.status()).toBe(400);
  expect((await wrong.json()).error).toBe('invalid_grant');
  const late = await token(request, { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: app.client_id, redirect_uri: APP_CALLBACK });
  expect((await late.json()).error).toBe('invalid_grant');

  // A fresh code, the right verifier: tokens, and the code can't be used twice
  const second = pkce();
  const code2 = (await decide(page, authorizeUrl({ client_id: app.client_id, code_challenge: second.challenge }))).searchParams.get('code')!;
  const form = { grant_type: 'authorization_code', code: code2, code_verifier: second.verifier, client_id: app.client_id, redirect_uri: APP_CALLBACK, resource: MCP };
  const ok = await token(request, form);
  expect(ok.status()).toBe(200);
  expect(ok.headers()['cache-control']).toBe('no-store');
  const tokens = (await ok.json()) as { access_token: string; refresh_token: string };
  expect((await (await token(request, form)).json()).error).toBe('invalid_grant');

  const client = await mcpClient(tokens.access_token);
  expect((await client.listTools()).tools.length).toBeGreaterThan(5);
  // Not for the REST API
  const rest = await request.get('/api/v1/memories', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  expect(rest.status()).toBe(403);
  expect(await rest.json()).toEqual({ error: 'This token works with MCP only' });

  // Refresh: new tokens; the old refresh token is dead, the new access token works
  const r1 = await token(request, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: app.client_id });
  expect(r1.status()).toBe(200);
  const next = (await r1.json()) as { access_token: string; refresh_token: string };
  expect(next.access_token).not.toBe(tokens.access_token);
  expect((await (await token(request, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: app.client_id })).json()).error).toBe('invalid_grant');
  await (await mcpClient(next.access_token)).listTools();

  // An expired access token: 401 that tells the client to refresh
  await db().apiToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const expired = await request.post('/api/mcp', { headers: { Authorization: `Bearer ${next.access_token}` }, data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  expect(expired.status()).toBe(401);
  expect(expired.headers()['www-authenticate']).toContain('error="invalid_token"');
  const r2 = await token(request, { grant_type: 'refresh_token', refresh_token: next.refresh_token, client_id: app.client_id });
  expect(r2.status()).toBe(200);

  // Another client can't use this client's refresh token
  const other = await registerPublic(request, 'Other app');
  const stolen = await token(request, { grant_type: 'refresh_token', refresh_token: ((await r2.json()) as { refresh_token: string }).refresh_token, client_id: other.client_id });
  expect((await stolen.json()).error).toBe('invalid_grant');
  // One connection per app in the list
  expect(await db().apiToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(1);
});

test('deny, a request with no PKCE, an address the app didn’t register, a wrong secret', async ({ page, request }) => {
  const user = await createUser();
  await catchCallbacks(page);
  const app = await registerPublic(request);

  // Signed out: sign in first, then the consent page (framing forbidden)
  const url = authorizeUrl({ client_id: app.client_id, redirect_uri: APP_CALLBACK, code_challenge: pkce().challenge, state: 'st-deny-01' });
  await page.goto(url);
  await expect(page).toHaveURL(/\/login\?callbackUrl=/);
  await page.getByLabel('Email').fill(user.email);
  await page.locator('input[name="password"]').fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Allow Test app?' })).toBeVisible();
  const direct = await page.request.get(url, { maxRedirects: 0 });
  expect(direct.headers()['x-frame-options']).toBe('DENY');

  const denied = await decide(page, url, 'Deny');
  expect(denied.searchParams.get('error')).toBe('access_denied');
  expect(denied.searchParams.get('state')).toBe('st-deny-01');
  expect(await db().oAuthCode.count({ where: { userId: user.id } })).toBe(0);

  // No PKCE: straight back to the app with invalid_request (a redirect; page.route can't catch one, so read it)
  const noPkce = await page.request.get(`/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: app.client_id, redirect_uri: APP_CALLBACK, state: 's2' })}`, {
    maxRedirects: 0,
  });
  expect(noPkce.status()).toBe(307);
  const location = new URL(noPkce.headers()['location']);
  expect(location.origin + location.pathname).toBe(APP_CALLBACK);
  expect(location.searchParams.get('error')).toBe('invalid_request');
  expect(location.searchParams.get('state')).toBe('s2');

  // An address it didn't register: never sent there
  await page.goto(authorizeUrl({ client_id: app.client_id, redirect_uri: 'https://evil.example/steal', code_challenge: pkce().challenge }));
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();
  await page.goto(authorizeUrl({ client_id: 'trc_unknown', code_challenge: pkce().challenge }));
  await expect(page.getByText('This app isn’t registered here')).toBeVisible();

  // A desktop app (Claude Code) registers a loopback address and listens on any free port
  const desktop = await request.post('/api/oauth/register', {
    data: { client_name: 'Claude Code', redirect_uris: ['http://localhost/callback'], token_endpoint_auth_method: 'none' },
  });
  const desktopId = ((await desktop.json()) as { client_id: string }).client_id;
  await page.goto(authorizeUrl({ client_id: desktopId, redirect_uri: 'http://localhost:54321/callback', code_challenge: pkce().challenge }));
  await expect(page.getByRole('heading', { name: 'Allow Claude Code?' })).toBeVisible();
  await page.goto(authorizeUrl({ client_id: desktopId, redirect_uri: 'http://localhost:54321/other', code_challenge: pkce().challenge }));
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible();

  // Registration: no http outside localhost; a confidential client needs its secret
  const bad = await request.post('/api/oauth/register', { data: { redirect_uris: ['http://evil.example/cb'] } });
  expect(bad.status()).toBe(400);
  expect((await bad.json()).error).toBe('invalid_redirect_uri');
  const secretApp = await request.post('/api/oauth/register', { data: { client_name: 'Secret app', redirect_uris: [APP_CALLBACK] } });
  const secret = (await secretApp.json()) as { client_id: string; client_secret: string; token_endpoint_auth_method: string };
  expect(secret).toMatchObject({ token_endpoint_auth_method: 'client_secret_basic', client_secret: expect.stringMatching(/^trs_/) });
  const noSecret = await token(request, { grant_type: 'refresh_token', refresh_token: 'trr_x', client_id: secret.client_id });
  expect(noSecret.status()).toBe(401);
  expect((await noSecret.json()).error).toBe('invalid_client');
  const basic = await request.post('/api/oauth/token', {
    form: { grant_type: 'refresh_token', refresh_token: 'trr_x' },
    headers: { Authorization: `Basic ${Buffer.from(`${secret.client_id}:${secret.client_secret}`).toString('base64')}` },
  });
  // Authenticated: only the refresh token is wrong
  expect((await basic.json()).error).toBe('invalid_grant');
});

test('a client known by its metadata document (CIMD) connects without registering', async ({ page, request }) => {
  const user: TestUser = await createUser();
  await catchCallbacks(page);
  await signIn(page, user, '/');
  const clientId = 'http://localhost:3999/oauth-client.json';
  const { verifier, challenge } = pkce();

  const callback = await decide(page, authorizeUrl({ client_id: clientId, redirect_uri: APP_CALLBACK, code_challenge: challenge }));
  const res = await token(request, { grant_type: 'authorization_code', code: callback.searchParams.get('code')!, code_verifier: verifier, client_id: clientId, redirect_uri: APP_CALLBACK });
  expect(res.status()).toBe(200);
  const { access_token } = (await res.json()) as { access_token: string };
  await (await mcpClient(access_token)).listTools();
  const row = await db().apiToken.findFirstOrThrow({ where: { userId: user.id, revokedAt: null }, include: { oauthClient: true } });
  expect(row.name).toBe('Fixture MCP app');
  expect(row.oauthClient).toMatchObject({ clientId, redirectUris: [APP_CALLBACK], secretHash: null });
});
