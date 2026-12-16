import { expect, test, type Page } from '@playwright/test';
import { isQuestion } from '../ui/lib/question';
import { createUser, db, indexed, seedMemory, signIn } from './helpers';

/**
 * Answers (stage 9.5) on the fake provider: the answer next to search results for a question,
 * "Save answer" (search, chat) → an "AI answer" memory, its page, "Ask again with fresh data",
 * "Continue in chat".
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ timeout: 60_000 });

// Web sources show site icons from Google: not in tests
test.beforeEach(async ({ context }) => {
  await context.route('https://www.google.com/s2/**', (r) => r.abort());
});

async function note(page: Page, title: string, text: string) {
  const res = await page.request.post('/api/v1/memories', { data: { kind: 'note', title, text } });
  const { id } = (await res.json()) as { id: string };
  await indexed(id);
  return id;
}

/** Asks the global chat over the API; the saved answer's message id */
async function askApi(page: Page, message: string) {
  const res = await page.request.post('/api/v1/chat', { data: { scope: 'global', message } });
  const done = /event: done\ndata: (.*)/.exec(await res.text());
  expect(done, 'the answer is done').toBeTruthy();
  return (JSON.parse(done![1]) as { message: { id: string } }).message.id;
}

const answerCard = (page: Page) => page.getByRole('region', { name: 'Answer from your memory' });
const fromMemory = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: /From your memory/ }) });

test('which searches read as questions', () => {
  for (const q of ['What about my cat?', 'cat?', 'where did we eat ramen in Osaka', 'как сварить борщ', 'что я читал про векторы']) {
    expect(isQuestion(q), q).toBe(true);
  }
  for (const q of ['kitten', 'vector search', '#travel', 'what', 'apartment documents', 'how to']) {
    expect(isQuestion(q), q).toBe(false);
  }
});

test('a question on the search screen gets an answer with sources; save it, open it; asked again — the same answer', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  const kitten = await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');
  await note(page, 'Automobile repair', 'The automobile goes to the shop on Monday.');

  // Words, not a question: results only
  await page.goto('/search?q=kitten');
  await expect(page.getByRole('heading', { level: 3, name: 'Kitten food' })).toBeVisible();
  await expect(answerCard(page)).toHaveCount(0);

  await page.goto(`/search?q=${encodeURIComponent('What about my cat?')}`);
  const card = answerCard(page);
  await expect(card).toContainText('From your memories: Kitten food');
  await expect(card).not.toContainText('Automobile repair');
  await expect(card).not.toContainText('Beyond your memory');
  await expect(card.getByRole('button', { name: 'Save answer' })).toBeVisible();
  // A citation opens its memory
  await card.getByRole('button', { name: 'Source 1: Kitten food' }).click();
  await expect(page).toHaveURL(`/m/${kitten}`);
  // The page is there (not just its address) before going back
  await expect(page.getByRole('heading', { level: 1, name: 'Kitten food' })).toBeVisible();

  // The same question again within a day: the answer given, no new conversation
  await page.goBack();
  await expect(card.getByRole('button', { name: 'Save answer' })).toBeVisible();
  await expect(card).toContainText('(1 questions so far)');
  expect(await db().conversation.count({ where: { userId: user.id } })).toBe(1);
  expect(await db().chatMessage.count({ where: { conversation: { userId: user.id } } })).toBe(2);

  await card.getByRole('button', { name: 'Save answer' }).click();
  await expect(card.getByText('Saved to AI answers')).toBeVisible();
  const saved = await db().memory.findFirstOrThrow({ where: { userId: user.id, kind: 'answer' }, include: { answer: { include: { sources: true } } } });
  expect(saved).toMatchObject({ title: 'What about my cat?', status: 'ready', source: 'ai' });
  expect(saved.contentText).toBe('From your memories: Kitten food. (1 questions so far)');
  expect(saved.answer!.sources).toEqual([expect.objectContaining({ section: 'memory', memoryId: kitten, title: 'Kitten food', position: 0 })]);

  await card.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(`/m/${saved.id}`);
  await expect(page.getByText('You asked')).toBeVisible();
  await expect(fromMemory(page)).toContainText('From your memories: Kitten food');
  await expect(fromMemory(page)).toContainText('1 memories');
  await fromMemory(page).getByRole('button', { name: /Kitten food/ }).click();
  await expect(page).toHaveURL(`/m/${kitten}`);

  // Saved once: the search screen and the chat remember it
  await page.goto(`/search?q=${encodeURIComponent('What about my cat?')}`);
  await expect(card.getByText('Saved to AI answers')).toBeVisible();
  expect(await db().memory.count({ where: { userId: user.id, kind: 'answer' } })).toBe(1);
  // The answer is a memory like any other: it is found
  await page.goto('/search?q=questions');
  await expect(page.getByRole('heading', { level: 3, name: 'What about my cat?' })).toBeVisible();
});

test('beyond your memory on the search screen: a part of its own, kept apart on the saved answer', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  await page.goto(`/search?q=${encodeURIComponent('kitten web?')}`);
  const card = answerCard(page);
  await expect(card).toContainText('Beyond your memory');
  await expect(card).toContainText('The web says: Web: kitten');
  // The fake searches the question without the word "web"
  await expect(card.getByRole('link', { name: /^Source 2: Web: kitten/ })).toHaveAttribute('href', /^https:\/\/example\.com\/kitten/);

  await card.getByRole('button', { name: 'Save answer' }).click();
  await card.getByRole('button', { name: 'Open' }).click();
  const beyond = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Beyond your memory' }) });
  await expect(beyond).toContainText('The web says: Web: kitten');
  await expect(beyond.getByRole('link', { name: /Web: kitten/ })).toHaveAttribute('href', /^https:\/\/example\.com\/kitten/);
  await expect(fromMemory(page)).not.toContainText('The web says');
});

test('continue in chat: the search answer opens as a conversation and goes on', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  await page.goto(`/search?q=${encodeURIComponent('What about my cat?')}`);
  await answerCard(page).getByRole('button', { name: 'Continue in chat' }).click();
  const chat = page.getByRole('region', { name: 'Ask your memory' });
  await expect(chat.getByText('What about my cat?')).toBeVisible();
  await expect(chat).toContainText('(1 questions so far)');
  await chat.getByLabel('Your question').fill('And the cat in the evening?');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat).toContainText('(2 questions so far)');
  expect(await db().conversation.count({ where: { userId: user.id } })).toBe(1);
});

test('save an answer from the chat', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');

  await page.getByRole('button', { name: 'Ask your memory' }).filter({ visible: true }).first().click();
  const chat = page.getByRole('region', { name: 'Ask your memory' });
  await chat.getByLabel('Your question').fill('What about my cat?');
  await chat.getByRole('button', { name: 'Send' }).click();
  await chat.getByRole('button', { name: 'Save answer' }).click();
  await expect(chat.getByText('Saved to AI answers')).toBeVisible();

  // Still saved after a reload
  await page.reload();
  await page.getByRole('button', { name: 'Ask your memory' }).filter({ visible: true }).first().click();
  await expect(chat.getByText('Saved to AI answers')).toBeVisible();
  await chat.getByRole('button', { name: 'Open' }).click();
  const saved = await db().memory.findFirstOrThrow({ where: { userId: user.id, kind: 'answer' } });
  await expect(page).toHaveURL(`/m/${saved.id}`);
  await expect(fromMemory(page)).toContainText('From your memories: Kitten food');
});

test('ask again with fresh data: new memories become sources, the answer itself never', async ({ page }) => {
  const user = await createUser();
  await signIn(page, user);
  await note(page, 'Kitten food', 'The kitten likes salmon pate every evening.');
  const messageId = await askApi(page, 'What about my cat?');
  const { id } = (await (await page.request.post('/api/v1/answers', { data: { messageId } })).json()) as { id: string };
  // The saved answer is indexed: it would match the question itself
  await indexed(id);
  await note(page, 'Kitten toys', 'A feather wand for the kitten.');

  await page.goto(`/m/${id}`);
  await expect(fromMemory(page)).toContainText('1 memories');
  await page.getByRole('button', { name: 'Ask again with fresh data' }).click();
  await expect(fromMemory(page)).toContainText('2 memories');
  await expect(fromMemory(page).getByRole('button', { name: /Kitten toys/ })).toBeVisible();
  await expect(fromMemory(page)).not.toContainText('What about my cat?');

  const sources = await db().answerSource.findMany({ where: { answerMemoryId: id }, orderBy: { position: 'asc' } });
  expect(sources.map((s) => s.title).sort()).toEqual(['Kitten food', 'Kitten toys']);
});

test('answers API: a session, own messages and answers only, saved once', async ({ page, request }) => {
  expect((await request.post('/api/v1/answers', { data: { messageId: 'x' } })).status()).toBe(401);
  expect((await request.post('/api/v1/answers/x/refresh')).status()).toBe(401);

  const user = await createUser();
  await signIn(page, user);
  await seedMemory(user.id, { title: 'Kitten food', contentText: 'kitten' });
  const messageId = await askApi(page, 'kitten');

  // Saving twice: one memory
  const first = await page.request.post('/api/v1/answers', { data: { messageId } });
  expect(first.status()).toBe(200);
  const again = await page.request.post('/api/v1/answers', { data: { messageId } });
  expect(await again.json()).toEqual(await first.json());
  expect(await db().memory.count({ where: { userId: user.id, kind: 'answer' } })).toBe(1);

  expect((await page.request.post('/api/v1/answers', { data: {} })).status()).toBe(400);
  expect((await page.request.post('/api/v1/answers', { data: { messageId, extra: 1 } })).status()).toBe(400);
  // The question is not an answer
  const question = await db().chatMessage.findFirstOrThrow({ where: { role: 'user', conversation: { userId: user.id } } });
  expect((await page.request.post('/api/v1/answers', { data: { messageId: question.id } })).status()).toBe(404);
  // A memory that isn't an answer can't be asked again
  const plain = await seedMemory(user.id, { title: 'Plain note' });
  expect((await page.request.post(`/api/v1/answers/${plain.id}/refresh`)).status()).toBe(404);

  const other = await createUser('Someone else');
  const conv = await db().conversation.create({ data: { userId: other.id, scope: 'global', title: 'Secret' } });
  const theirMessage = await db().chatMessage.create({ data: { conversationId: conv.id, role: 'assistant', content: 'Secret' } });
  expect((await page.request.post('/api/v1/answers', { data: { messageId: theirMessage.id } })).status()).toBe(404);
  const theirAnswer = await seedMemory(other.id, { kind: 'answer', title: 'Their answer' });
  expect((await page.request.post(`/api/v1/answers/${theirAnswer.id}/refresh`)).status()).toBe(404);
});
