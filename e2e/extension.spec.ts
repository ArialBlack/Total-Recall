import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, test, expect, type APIRequestContext } from '@playwright/test';
import { captureData, type Capture } from '../chrome-extension/src/lib/capture';
import { parseTwitterThread } from '../chrome-extension/src/lib/twitter-parser';
import { E2E_BASE_URL } from './env';
import { SITE, createApiToken, createUser, db, pngFile, processed } from './helpers';

/**
 * The Chrome extension against the API: the bodies come from the extension's own code
 * (chrome-extension/src/lib/capture.ts), and the built extension connects in Chromium.
 */

test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** What the extension's saveMemory sends for a page, a link, a quote, an article, a thread */
async function send(request: APIRequestContext, token: string, capture: Capture) {
  const res = await request.post('/api/v1/memories', { headers: bearer(token), data: captureData(capture) });
  expect(res.status(), await res.text()).toBe(201);
  return processed((await res.json()).id);
}

test('a page, a quote and a picture from the extension become a link, a note and a photo', async ({ request }) => {
  const user = await createUser();
  const token = await createApiToken(user.id);

  // The toolbar popup: the open tab with a note
  const page = await send(request, token, { kind: 'link', url: `${SITE}/article`, title: 'Tab title', note: '  Read later ' });
  expect(page).toMatchObject({ kind: 'link', status: 'ready', source: 'extension', title: 'Tab title', note: 'Read later', siteName: 'Fixture Site' });
  expect(page.contentText).toContain('quick brown fox');
  expect(page.assets.filter((a) => a.kind === 'cover')).toHaveLength(1);

  // Selected text: a note that remembers its page
  const quote = await send(request, token, { kind: 'quote', text: 'A sentence worth keeping.', pageUrl: `${SITE}/article`, title: 'Fixture article' });
  expect(quote).toMatchObject({ kind: 'note', status: 'ready', source: 'extension', title: 'Fixture article', url: `${SITE}/article` });
  expect(quote.contentText).toBe('A sentence worth keeping.');

  // A picture: the extension downloads it and sends the file next to `data`
  const res = await request.post('/api/v1/memories', {
    headers: bearer(token),
    multipart: { data: JSON.stringify(captureData({ kind: 'image', pageUrl: `${SITE}/article` })), files: await pngFile('photo.png') },
  });
  expect(res.status()).toBe(201);
  const photo = await processed((await res.json()).id);
  expect(photo).toMatchObject({ kind: 'image', status: 'ready', source: 'extension', url: `${SITE}/article` });
  expect(photo.assets.filter((a) => a.kind === 'image')).toHaveLength(1);
});

test('an article picked on the page wins over the download, and a page the server can’t reach still saves', async ({ request }) => {
  const user = await createUser();
  const token = await createApiToken(user.id);

  // The server reads the page for its site and cover, but the text is the part the user picked
  const picked = await send(request, token, {
    kind: 'link',
    url: `${SITE}/article`,
    title: 'Fixture article',
    content: '<h2>The picked part</h2><p>Only the selected paragraph.</p>',
  });
  expect(picked).toMatchObject({ status: 'ready', title: 'Fixture article', siteName: 'Fixture Site' });
  expect(picked.contentText).toContain('Only the selected paragraph.');
  expect(picked.contentText).not.toContain('quick brown fox');
  expect(picked.assets.filter((a) => a.kind === 'cover')).toHaveLength(1);

  // Behind a login (here: a 404): ready with what the browser sent, not failed; scripts are gone
  const walled = await send(request, token, {
    kind: 'link',
    url: `${SITE}/members-only`,
    title: 'Paywalled story',
    content: '<p>Paid text the server never sees.</p><script>alert(1)</script>',
  });
  expect(walled).toMatchObject({ status: 'ready', error: null, title: 'Paywalled story' });
  expect(walled.contentText).toContain('Paid text the server never sees.');
  expect(walled.contentHtml).not.toContain('script');

  // The same link without the page's text fails as before
  const bare = await send(request, token, { kind: 'link', url: `${SITE}/members-only` });
  expect(bare.status).toBe('failed');
});

test('an X thread is read from the page and saved with its posts', async ({ page, request }) => {
  const user = await createUser();
  const token = await createApiToken(user.id);

  // What X renders (the parts the parser reads)
  await page.setContent(`
    <article data-testid="tweet">
      <div data-testid="User-Name"><a role="link" href="/alice">Alice</a><a role="link" href="/alice">@alice</a></div>
      <time datetime="2026-12-01T10:00:00.000Z">Dec 1</time>
      <div data-testid="tweetText">Thread on <b>&lt;memory&gt;</b><br>with a second line</div>
      <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/abc.jpg?format=jpg&amp;name=small"></div>
    </article>
    <article data-testid="tweet">
      <div data-testid="User-Name"><a role="link" href="/alice">Alice</a></div>
      <div data-testid="tweetText">Second post</div>
    </article>`);
  // evaluate() sends only the function's body, like chrome.scripting.executeScript({ func })
  const thread = await page.evaluate(parseTwitterThread, 'https://x.com/alice/status/123');
  expect(thread).not.toBeNull();
  expect(thread!.count).toBe(2);
  expect(thread!.title).toBe('@alice: Thread on <memory> with a second line');
  expect(thread!.htmlContent).toContain('&lt;memory&gt;<br>with a second line');
  expect(thread!.htmlContent).toContain('<img src="https://pbs.twimg.com/media/abc.jpg?name=large"');
  expect(thread!.htmlContent).toContain('<hr>');

  // Saved as the link's content (the fixture site stands in for x.com, which the server can't read)
  const saved = await send(request, token, { kind: 'link', url: `${SITE}/alice/status/123`, title: thread!.title, content: thread!.htmlContent });
  expect(saved).toMatchObject({ status: 'ready', title: '@alice: Thread on <memory> with a second line' });
  expect(saved.contentText).toContain('Second post');
});

test('GET /me tells whose token it is; unknown fields are refused', async ({ request }) => {
  const user = await createUser('Clip Owner');
  const token = await createApiToken(user.id);
  const me = await request.get('/api/v1/me', { headers: bearer(token) });
  expect(await me.json()).toEqual({ name: 'Clip Owner', email: user.email });
  expect((await request.get('/api/v1/me')).status()).toBe(401);

  // The old extension sent `metadata`: the API is strict about its fields
  const old = await request.post('/api/v1/memories', { headers: bearer(token), data: { kind: 'link', url: `${SITE}/article`, metadata: {} } });
  expect(old.status()).toBe(400);
});

test.describe('the built extension', () => {
  const dist = path.resolve('chrome-extension/dist');

  test.beforeAll(() => {
    test.setTimeout(180_000);
    const cwd = path.resolve('chrome-extension');
    if (!existsSync(path.join(cwd, 'node_modules'))) execSync('npm ci --no-audit --no-fund', { cwd, stdio: 'pipe' });
    execSync('npm run build', { cwd, stdio: 'pipe' });
  });

  test('connects with the token from Settings and says who it is', async () => {
    const user = await createUser('Extension Owner');
    const token = await createApiToken(user.id);
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    });
    try {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const id = new URL(worker.url()).host;
      const page = await context.newPage();

      // Not connected yet: the popup says how
      await page.goto(`chrome-extension://${id}/src/popup/index.html`);
      await expect(page.getByText('Connect the extension first')).toBeVisible();

      // Options: a wrong token, then the right one
      await page.goto(`chrome-extension://${id}/src/options/index.html`);
      await page.getByLabel('Server address').fill(E2E_BASE_URL);
      await page.getByLabel('API token').fill('tr_not-a-real-token');
      await page.getByRole('button', { name: 'Save and check connection' }).click();
      await expect(page.getByRole('status')).toHaveText(/The token is wrong or revoked/);

      await page.getByLabel('API token').fill(token);
      await page.getByRole('button', { name: 'Save and check connection' }).click();
      await expect(page.getByRole('status')).toHaveText(`Connected as Extension Owner (${user.email})`);

      // Kept after a reload; the popup now offers to save (its own page isn't a web page)
      await page.reload();
      await expect(page.getByLabel('API token')).toHaveValue(token);
      await page.goto(`chrome-extension://${id}/src/popup/index.html`);
      await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
      await expect(page.getByText('Only web pages (http and https) can be saved.')).toBeVisible();

      const used = await db().apiToken.findFirstOrThrow({ where: { userId: user.id } });
      expect(used.lastUsedAt).not.toBeNull();
    } finally {
      await context.close();
    }
  });
});
