import { test, expect, type Page } from '@playwright/test';
import {
  SITE,
  createUser,
  db,
  latestMemory,
  pdfFile,
  pngFile,
  processed,
  seedCollection,
  seedMemory,
  signIn,
} from './helpers';

/** Every test signs in as its own fresh user */
test.use({ storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await db().$disconnect();
});

const cards = (page: Page) => page.locator('main article');
const card = (page: Page, title: string) =>
  cards(page).filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const quickBox = (page: Page) => page.getByRole('textbox', { name: 'What do you want to remember?' });

async function openNewMemory(page: Page, tab: 'Note' | 'Link' | 'Photo' | 'Product' | 'File') {
  await page.locator('aside').getByRole('button', { name: 'New memory' }).click();
  const dialog = page.getByRole('dialog', { name: 'New memory' });
  await dialog.getByRole('tab', { name: tab }).click();
  return dialog;
}

/** Save in the dialog and wait for "Got it!" */
async function saveAndWait(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Got it!')).toBeVisible({ timeout: 20_000 });
  return dialog;
}

/* ───────────── Quick capture ───────────── */

test('a quick note lands at the top of the feed', async ({ page }) => {
  const user = await createUser();
  await seedMemory(user.id, { title: 'Older one', createdAt: new Date(2020, 0, 1) });
  await signIn(page, user);

  await quickBox(page).fill('Buy oat milk\nand fresh bread');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(cards(page).first()).toContainText('Buy oat milk');
  await expect(quickBox(page)).toHaveValue('');
  await expect(page.locator('main').getByRole('button', { name: /^All/ })).toContainText('2');

  const m = await latestMemory(user.id);
  expect(m.kind).toBe('note');
  expect(m.status).toBe('ready');
  expect(m.contentText).toBe('Buy oat milk\nand fresh bread');
  expect(m.source).toBe('web');
});

test('a pasted link is processed: title, text, site and our own copy of the cover', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  await quickBox(page).fill(`${SITE}/article`);
  await page.keyboard.press('Enter');
  // The card appears at once and turns ready by itself
  await expect(card(page, 'Fixture article')).toBeVisible({ timeout: 20_000 });
  await expect(card(page, 'Fixture article').locator('img[src^="/api/v1/assets/"]')).toBeVisible();

  const m = await processed((await latestMemory(user.id)).id);
  expect(m.status).toBe('ready');
  expect(m.kind).toBe('link');
  expect(m.title).toBe('Fixture article');
  expect(m.excerpt).toBe('An article made for tests');
  expect(m.siteName).toBe('Fixture Site');
  expect(m.contentText).toContain('quick brown fox explores pgvector');
  expect(m.contentText).not.toContain('Menu Home About');
  expect(m.coverUrl).toBe(`${SITE}/cover.png`);
  const cover = m.assets.find((a) => a.kind === 'cover');
  expect(cover).toMatchObject({ mime: 'image/webp', width: 1200, height: 630 });
});

test('files dropped onto quick capture open the dialog with them', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  const dataTransfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Shopping list: apples, pears'], 'list.txt', { type: 'text/plain' }));
    return dt;
  });
  await quickBox(page).dispatchEvent('drop', { dataTransfer });
  const dialog = page.getByRole('dialog', { name: 'New memory' });
  await expect(dialog.getByRole('tab', { name: 'File' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByText('list.txt')).toBeVisible();
  await saveAndWait(page);

  const m = await processed((await latestMemory(user.id)).id);
  expect(m.kind).toBe('file');
  expect(m.contentText).toBe('Shopping list: apples, pears');
});

/* ───────────── The New memory dialog ───────────── */

test('a link from the dialog: preview, note, collection, tag and to-do are saved', async ({ page }) => {
  const user = await createUser();
  const col = await seedCollection(user.id, 'Reading', '📚');
  await signIn(page, user);

  const dialog = await openNewMemory(page, 'Link');
  await dialog.getByRole('textbox', { name: 'Page URL' }).fill(`${SITE}/article-2`);
  await expect(dialog.getByText('Fixture article')).toBeVisible();
  await expect(dialog.getByText('An article made for tests')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Why does it matter?' }).fill('Sasha recommended it');
  await dialog.getByRole('button', { name: /Reading/ }).click();
  await dialog.getByRole('textbox', { name: 'Add a tag' }).fill('Postgres');
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Make it a to-do' }).click();
  await (await saveAndWait(page)).getByRole('button', { name: 'Open memory' }).click();

  await expect(page).toHaveURL(/\/m\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Fixture article' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Why I saved it' })).toHaveValue('Sasha recommended it');
  await expect(page.getByRole('button', { name: 'Remove tag postgres' })).toBeVisible();
  const m = await db().memory.findFirstOrThrow({
    where: { userId: user.id },
    include: { tags: { include: { tag: true } }, collections: true },
  });
  expect(m.todoVerb).toBe('do');
  expect(m.note).toBe('Sasha recommended it');
  // The tag typed in the dialog is accepted (AI may add its own suggestions next to it)
  expect(m.tags.filter((t) => t.status === 'accepted').map((t) => t.tag.name)).toEqual(['postgres']);
  expect(m.collections.map((c) => c.collectionId)).toEqual([col.id]);
});

test('a product page fills in the price and store; the to-do is "buy"', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  const dialog = await openNewMemory(page, 'Product');
  await dialog.getByRole('textbox', { name: 'Product link' }).fill(`${SITE}/product`);
  await expect(dialog.getByText('Found the product')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Price' })).toHaveValue('89');
  await expect(dialog.getByRole('textbox', { name: 'Store' })).toHaveValue('Lamp Store');
  await expect(dialog.getByRole('button', { name: 'Make it a to-do' })).toHaveCount(0);
  await saveAndWait(page);

  const m = await processed((await latestMemory(user.id)).id);
  expect(m.kind).toBe('product');
  expect(m.title).toBe('Portable lamp');
  expect(Number(m.price)).toBe(89);
  expect(m.currency).toBe('USD');
  expect(m.store).toBe('Lamp Store');
  expect(m.todoVerb).toBe('buy');
  expect(m.assets.find((a) => a.kind === 'cover')).toBeTruthy();
});

test('photos are uploaded, measured and get previews', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  const dialog = await openNewMemory(page, 'Photo');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dialog.getByLabel('Choose photos').setInputFiles([await pngFile('wide.png', 640, 320), await pngFile('tall.png', 300, 600, '#aa2266')]);
  await expect(dialog.locator('img[alt="wide.png"]')).toBeVisible();
  await expect(dialog.locator('img[alt="tall.png"]')).toBeVisible();
  await (await saveAndWait(page)).getByRole('button', { name: 'Open memory' }).click();
  await expect(page).toHaveURL(/\/m\//);

  const m = await processed((await latestMemory(user.id)).id);
  expect(m.kind).toBe('image');
  const photos = m.assets.filter((a) => a.kind === 'image').sort((a, b) => a.position - b.position);
  expect(photos.map((a) => [a.fileName, a.width, a.height, a.mime])).toEqual([
    ['wide.png', 640, 320, 'image/png'],
    ['tall.png', 300, 600, 'image/png'],
  ]);
  expect(photos.every((a) => a.thumbPath)).toBe(true);
  const thumb = await page.request.get(`/api/v1/assets/${photos[0].id}?thumb`);
  expect(thumb.headers()['content-type']).toBe('image/webp');
  // The memory page shows the originals
  await expect(page.locator(`main img[src="/api/v1/assets/${photos[0].id}"]`).first()).toBeAttached();
});

test('a PDF is stored, its text extracted, and it can be downloaded', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);

  const dialog = await openNewMemory(page, 'File');
  await dialog.getByLabel('Choose a file').setInputFiles(pdfFile('report.pdf', 'Quarterly numbers look great'));
  await expect(dialog.getByText('report.pdf')).toBeVisible();
  await (await saveAndWait(page)).getByRole('button', { name: 'Open memory' }).click();

  const m = await processed((await latestMemory(user.id)).id);
  expect(m.status).toBe('ready');
  expect(m.contentText).toBe('Quarterly numbers look great');
  await expect(page.getByRole('heading', { level: 1, name: 'report.pdf' })).toBeVisible();
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href');
  const res = await page.request.get(href!);
  expect(res.headers()['content-disposition']).toMatch(/^attachment;/);
  expect((await res.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('a page in windows-1251 is read correctly', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'link', url: `${SITE}/cp1251` } });
  expect(res.status()).toBe(201);
  const m = await processed((await res.json()).id);
  expect(m.title).toBe('Привет мир');
});

test('an old-style page: nested blocks give their text once, <br><br> separates paragraphs', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'link', url: `${SITE}/essay` } });
  expect(res.status()).toBe(201);
  const m = await processed((await res.json()).id);
  const text = m.contentText ?? '';
  for (const s of ['July 2023', 'The first paragraph of the essay.', 'The second paragraph, after a break.', 'A point in a list.']) {
    expect(text.split(s).length - 1, s).toBe(1);
  }
  expect(text).toContain('July 2023\n\nThe first paragraph of the essay.\n\nThe second paragraph, after a break.');
});

/* ───────────── Failures, retry, reindex, cover ───────────── */

test('private addresses are never fetched, also not through a redirect', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const api = page.request;

  for (const url of ['http://127.0.0.1:7432/', 'http://169.254.169.254/latest/meta-data/', `${SITE}/to-private`, 'http://[::1]:7432/']) {
    const res = await api.post('/api/v1/memories', { data: { kind: 'link', url } });
    expect(res.status()).toBe(201);
    const m = await processed((await res.json()).id);
    expect(m.status, url).toBe('failed');
    expect(m.error, url).toMatch(/^Blocked address/);
  }
  const preview = await api.get(`/api/v1/preview?url=${encodeURIComponent('http://10.0.0.1/')}`);
  expect(preview.status()).toBe(400);
  expect((await preview.json()).error).toMatch(/^Blocked address/);
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://example.com/x']) {
    const res = await api.post('/api/v1/memories', { data: { kind: 'link', url } });
    expect(res.status(), url).toBe(400);
  }
});

test('a failed memory shows why and can be retried; reindex reads the page again', async ({ page }) => {
  test.slow(); // three rounds of background processing
  const user = await createUser();
  await signIn(page, user);

  await quickBox(page).fill(`${SITE}/missing`);
  await page.keyboard.press('Enter');
  const failedCard = cards(page).first();
  await expect(failedCard.getByText('Processing failed')).toBeVisible({ timeout: 20_000 });
  const m = await latestMemory(user.id);
  expect(m.error).toBe('The page doesn’t exist (404)');

  // Retry from the card: back to processing, then failed again
  const retried = page.waitForResponse((r) => r.url().endsWith(`/api/v1/memories/${m.id}/process`));
  await failedCard.getByRole('button', { name: 'Retry' }).click();
  expect((await (await retried).json()).status).toBe('processing');
  await expect(failedCard.getByText('Processing failed')).toBeVisible({ timeout: 20_000 });

  // The memory page explains it
  await page.goto(`/m/${m.id}`);
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t process this memory' })).toContainText('The page doesn’t exist (404)');

  // Reindex a ready link: it is read again and stays ready
  const link = await seedMemory(user.id, { kind: 'link', title: '', url: `${SITE}/article`, status: 'ready' });
  await page.goto(`/m/${link.id}`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Reindex' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fixture article' })).toBeVisible({ timeout: 20_000 });
  const again = await processed(link.id);
  expect(again.contentText).toContain('quick brown fox');
});

test('the cover can be changed from the memory page', async ({ page }) => {
  const user = await createUser();
  const m = await seedMemory(user.id, { title: 'Needs a picture' });
  await signIn(page, user, `/m/${m.id}`);

  const upload = async (color: string) => {
    const done = page.waitForResponse((r) => r.url().endsWith(`/api/v1/memories/${m.id}/cover`) && r.ok());
    await page.getByLabel('Choose a cover').setInputFiles(await pngFile('cover.png', 900, 600, color));
    await done;
  };
  await upload('#ff0000');
  await expect(page.locator('main figure img[src^="/api/v1/assets/"]')).toBeVisible();
  const first = await db().asset.findFirstOrThrow({ where: { memoryId: m.id, kind: 'cover' } });
  expect(first).toMatchObject({ mime: 'image/webp', width: 900, height: 600 });

  await upload('#00ff00');
  const covers = await db().asset.findMany({ where: { memoryId: m.id, kind: 'cover' } });
  expect(covers).toHaveLength(1);
  expect(covers[0].id).not.toBe(first.id);
});

/* ───────────── API validation ───────────── */

test('creating memories validates the input', async ({ page, playwright }) => {
  const owner = await createUser();
  const other = await createUser();
  const theirs = await seedCollection(other.id, 'Not yours');
  await signIn(page, owner);
  const api = page.request;
  const post = (data: object) => api.post('/api/v1/memories', { data });
  const upload = (data: object, files: { name: string; mimeType: string; buffer: Buffer }[]) =>
    api.post('/api/v1/memories', {
      multipart: { data: JSON.stringify(data), ...Object.fromEntries(files.map((f, i) => [i ? `files${i}` : 'files', f])) },
    });

  expect((await post({ kind: 'note', text: '   ' })).status()).toBe(400);
  expect((await post({ kind: 'link' })).status()).toBe(400);
  expect((await post({ kind: 'image' })).status()).toBe(400);
  expect((await post({ kind: 'note', text: 'x', userId: other.id })).status()).toBe(400);
  expect((await post({ kind: 'note', text: 'x', collectionIds: [theirs.id] })).status()).toBe(400);
  expect((await post({ kind: 'answer', text: 'x' })).status()).toBe(400);

  const svg = { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') };
  const bad = await upload({ kind: 'image' }, [svg]);
  expect(bad.status()).toBe(400);
  expect((await bad.json()).error).toContain('isn’t a photo');
  expect((await upload({ kind: 'note', text: 'x' }, [await pngFile('a.png')])).status()).toBe(400);

  // Nothing was created by the bad requests
  expect(await db().memory.count({ where: { userId: owner.id } })).toBe(0);

  // Without a session
  const anon = await playwright.request.newContext({ baseURL: page.url() });
  expect((await anon.post('/api/v1/memories', { data: { kind: 'note', text: 'x' } })).status()).toBe(401);
  expect((await anon.get(`/api/v1/preview?url=${encodeURIComponent(`${SITE}/article`)}`)).status()).toBe(401);
  await anon.dispose();
});
