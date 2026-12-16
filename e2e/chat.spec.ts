import { expect, test, type Locator, type Page } from '@playwright/test';
import { createUser, db, indexed, pdfFile, seedCollection, seedMemory, signIn } from './helpers';

/**
 * The chat assistant (stage 9.4) on the fake provider: it names the memories that share a word (or a
 * synonym) with the question and cites them; "web" in the question runs the web_search tool; it
 * tells how many questions it saw — proof that the history reaches the model.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ timeout: 60_000 });

async function note(page: Page, title: string, text: string) {
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'note', title, text } });
  const { id } = (await res.json()) as { id: string };
  await indexed(id);
  return id;
}

async function ask(chat: Locator, question: string) {
  const answers = chat.getByLabel('Sources');
  const before = await answers.count();
  await chat.getByLabel('Your question').fill(question);
  await chat.getByRole('button', { name: 'Send' }).click();
  // The answer is saved once its sources come (they arrive with the final message)
  await expect(answers).toHaveCount(before + 1);
}

function openGlobal(page: Page) {
  return page.getByRole('button', { name: 'Ask your memory' }).filter({ visible: true }).first().click();
}

test('a document without a title is named by its file in the answer and its sources', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const res = await page.request.post('/api/v1/memories', {
    multipart: { data: JSON.stringify({ kind: 'file' }), files: pdfFile('lease-2027.pdf', 'One kitten is allowed in the apartment') },
  });
  expect(res.status()).toBe(201);
  await indexed((await res.json()).id);

  const chat = await page.request.post('/api/v1/chat', { data: { scope: 'global', message: 'What about my cat?' } });
  const done = (await chat.text()).split('\n\n').find((e) => e.startsWith('event: done'));
  const message = JSON.parse(done!.split('\ndata: ')[1]).message as { content: string; sources: { title: string }[] };
  expect(message.content).toContain('From your memories: **lease-2027.pdf** [1]');
  expect(message.sources.map((s) => s.title)).toEqual(['lease-2027.pdf']);
});

test('ask your memory: a streamed answer with citations that open the memory; history; new chat', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const kitten = await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');
  await note(page, 'Automobile repair', 'The automobile goes to the shop on Monday.');

  await openGlobal(page);
  const chat = page.getByRole('region', { name: 'Ask your memory' });
  await ask(chat, 'What about my cat?');
  await expect(chat).toContainText('From your memories: Kitten food');
  await expect(chat).toContainText('(1 questions so far)');
  await expect(chat).not.toContainText('Automobile repair');
  await expect(chat.getByLabel('Sources')).toContainText('Kitten food');

  // The follow-up sees the first question
  await ask(chat, 'And the cat in the evening?');
  await expect(chat).toContainText('(2 questions so far)');

  // A citation opens its memory
  await chat.getByRole('button', { name: 'Source 1: Kitten food' }).first().click();
  await expect(page).toHaveURL(`/m/${kitten}`);
  await expect(chat).toHaveCount(0);

  // The latest conversation opens again
  await page.reload();
  await openGlobal(page);
  await expect(chat.getByText('What about my cat?')).toBeVisible();
  await expect(chat).toContainText('(2 questions so far)');

  // New chat: an empty conversation, and the model starts afresh
  await chat.getByRole('button', { name: 'New chat' }).click();
  await expect(chat.getByText('What about my cat?')).toHaveCount(0);
  await ask(chat, 'Where is the automobile?');
  await expect(chat).toContainText('From your memories: Automobile repair');
  await expect(chat).toContainText('(1 questions so far)');
  expect(await db().conversation.count({ where: { userId: user.id, scope: 'global' } })).toBe(2);

  await page.reload();
  await openGlobal(page);
  await expect(chat.getByText('Where is the automobile?')).toBeVisible();
  await expect(chat.getByText('What about my cat?')).toHaveCount(0);
});

test('memory chat answers from that memory only, and keeps its history', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const repair = await note(page, 'Automobile repair', 'The automobile goes to the shop on Monday.');
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  await page.goto(`/m/${repair}`);
  await page.getByRole('button', { name: 'Ask AI' }).filter({ visible: true }).click();
  const chat = page.getByRole('region', { name: 'Ask about this memory' });
  await ask(chat, 'What does the kitten eat?');
  // One memory: it is always the one the answer is about
  await expect(chat).toContainText('From your memories: Automobile repair');
  await expect(chat).not.toContainText('Kitten food');
  await ask(chat, 'Which day?');
  await expect(chat).toContainText('(2 questions so far)');

  await page.reload();
  await page.getByRole('button', { name: 'Ask AI' }).filter({ visible: true }).click();
  await expect(chat.getByText('Which day?')).toBeVisible();
  await expect(chat).toContainText('(2 questions so far)');
  // A memory has one conversation, no "New chat"
  await expect(chat.getByRole('button', { name: 'New chat' })).toHaveCount(0);
});

test('collection chat sees the collection only', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const kitten = await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');
  const repair = await note(page, 'Automobile repair', 'The automobile goes to the shop on Monday.');
  await note(page, 'Cat toys', 'A feather wand for the cat.');
  const col = await seedCollection(user.id, 'Home stuff', '🏠');
  await db().memoryCollection.createMany({ data: [kitten, repair].map((memoryId) => ({ memoryId, collectionId: col.id })) });

  await page.goto(`/collections/${col.id}`);
  await page.getByRole('button', { name: 'Ask this collection' }).click();
  const chat = page.getByRole('region', { name: 'Ask this collection' });
  await ask(chat, 'What about the cat?');
  await expect(chat).toContainText('From your memories: Kitten food');
  await expect(chat).not.toContainText('Cat toys');
  await expect(chat).not.toContainText('Automobile repair');
});

test('beyond your memory: web results, cited and linked; none when web search is off', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  await openGlobal(page);
  const chat = page.getByRole('region', { name: 'Ask your memory' });
  await ask(chat, 'kitten web');
  await expect(chat).toContainText('Beyond your memory');
  await expect(chat).toContainText('The web says: Web: kitten');
  // [W1] became [2]: after the memory it cites
  const sources = chat.getByLabel('Sources');
  await expect(sources.getByRole('button', { name: /Kitten food/ })).toBeVisible();
  await expect(sources.getByRole('link', { name: /Web: kitten/ })).toHaveAttribute('href', 'https://example.com/kitten');
  await expect(chat.getByRole('link', { name: 'Source 2: Web: kitten' })).toHaveAttribute('target', '_blank');

  await db().userSettings.upsert({ where: { userId: user.id }, create: { userId: user.id, aiWeb: false }, update: { aiWeb: false } });
  await ask(chat, 'kitten web again');
  await expect(chat).toContainText('(2 questions so far)');
  await expect(chat.getByText('Beyond your memory')).toHaveCount(1);
});

test('beyond your memory comes after the memories, once; a sentence announcing the search never shows', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  const res = await page.request.post('/api/v1/chat', { data: { scope: 'global', message: 'kitten web announce' } });
  const events = (await res.text())
    .split('\n\n')
    .filter(Boolean)
    .map((e) => ({ type: e.split('\n')[0].slice('event: '.length), data: JSON.parse(e.split('\ndata: ')[1]) }));
  expect(events.find((e) => e.type === 'searching')?.data).toEqual({ query: 'kitten' });
  // Nothing streamed announces the search either
  const streamed = events.filter((e) => e.type === 'delta').map((e) => e.data.text as string).join('');
  const done = events.find((e) => e.type === 'done')!.data.message as { content: string };
  for (const text of [streamed, done.content]) {
    expect(text).not.toContain('Let me look this up');
    expect(text.split('**Beyond your memory**')).toHaveLength(2);
  }
  expect(done.content).toBe('From your memories: **Kitten food** [1]. (1 questions so far)\n\n**Beyond your memory**\nThe web says: Web: kitten [2]');

  // No web, nothing to add: no "Beyond" part at all
  const plain = await page.request.post('/api/v1/chat', { data: { scope: 'global', message: 'kitten' } });
  expect(await plain.text()).not.toContain('Beyond your memory');

  await openGlobal(page);
  const chat = page.getByRole('region', { name: 'Ask your memory' });
  await expect(chat.getByText('kitten', { exact: true })).toBeVisible();
  await expect(chat).not.toContainText('Beyond your memory');
});

test('a failed answer shows an error; the next question works', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  await openGlobal(page);
  const chat = page.getByRole('region', { name: 'Ask your memory' });
  const send = async (q: string) => {
    await chat.getByLabel('Your question').fill(q);
    await chat.getByRole('button', { name: 'Send' }).click();
  };
  await send('kitten [ai-fail]');
  await expect(chat.getByText('Something went wrong while answering — try again.')).toBeVisible();
  await send('kitten [ai-refuse]');
  await expect(chat.getByText('The assistant can’t help with this one.')).toBeVisible();
  await ask(chat, 'kitten');
  await expect(chat).toContainText('From your memories: Kitten food');
});

test('chat API: a session, own memories, collections and conversations only, valid scopes', async ({ page, request }) => {
  expect((await request.get('/api/v1/chat?scope=global')).status()).toBe(401);
  expect((await request.post('/api/v1/chat', { data: { scope: 'global', message: 'hi' } })).status()).toBe(401);

  const user = await createUser();
  await signIn(page, user);
  const mine = await seedMemory(user.id, { title: 'Mine', contentText: 'salmon' });

  const other = await createUser('Someone else');
  const theirs = await seedMemory(other.id, { title: 'Not yours' });
  const theirCol = await seedCollection(other.id, 'Not yours');
  const theirConv = await db().conversation.create({ data: { userId: other.id, scope: 'global', title: 'Secret' } });

  for (const q of [`scope=memory&memoryId=${theirs.id}`, `scope=collection&collectionId=${theirCol.id}`, `scope=global&conversationId=${theirConv.id}`]) {
    expect((await page.request.get(`/api/v1/chat?${q}`)).status(), q).toBe(404);
  }
  for (const data of [
    { scope: 'memory', memoryId: theirs.id, message: 'hi' },
    { scope: 'collection', collectionId: theirCol.id, message: 'hi' },
    { scope: 'global', conversationId: theirConv.id, message: 'hi' },
  ]) {
    expect((await page.request.post('/api/v1/chat', { data })).status(), data.scope).toBe(404);
  }
  expect(await db().chatMessage.count({ where: { conversationId: theirConv.id } })).toBe(0);

  // Scope and its id go together
  for (const data of [
    { scope: 'memory', message: 'hi' },
    { scope: 'global', memoryId: mine.id, message: 'hi' },
    { scope: 'memory', memoryId: mine.id, conversationId: theirConv.id, message: 'hi' },
    { scope: 'memory', memoryId: mine.id, message: '   ' },
  ]) {
    expect((await page.request.post('/api/v1/chat', { data })).status(), JSON.stringify(data)).toBe(400);
  }

  // The stream: meta → delta… → done, and both messages are saved
  const res = await page.request.post('/api/v1/chat', { data: { scope: 'memory', memoryId: mine.id, message: 'What is it?' } });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/event-stream');
  const body = await res.text();
  expect(body).toMatch(/^event: meta\n/);
  expect(body).toContain('event: delta');
  expect(body).toMatch(/event: done\ndata: .*From your memories: \*\*Mine\*\* \[1\]/);

  const thread = (await (await page.request.get(`/api/v1/chat?scope=memory&memoryId=${mine.id}`)).json()) as {
    messages: { role: string; content: string; sources?: { memoryId?: string }[] }[];
  };
  expect(thread.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  expect(thread.messages[1].sources).toEqual([expect.objectContaining({ memoryId: mine.id })]);
});
