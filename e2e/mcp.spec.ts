import { test, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApiToken, createUser, db, seedCollection, seedMemory, seedTag, signIn } from './helpers';
import { E2E_BASE_URL } from './env';

/** /api/mcp — the MCP server, driven by the real MCP client (as Claude Code connects) */

test.use({ storageState: { cookies: [], origins: [] } });

const clients: Client[] = [];
test.afterAll(async () => {
  await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
  await db().$disconnect();
});

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function connect(token: string, base = E2E_BASE_URL) {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/api/mcp', base), { requestInit: { headers: bearer(token) } }));
  clients.push(client);
  return client;
}

interface Result {
  isError?: boolean;
  content: { type: string; text: string }[];
}

/** Calls a tool; its answer parsed (or the error text when the tool failed) */
async function call<T = unknown>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = (await client.callTool({ name, arguments: args })) as Result;
  if (res.isError) throw new Error(res.content[0].text);
  return JSON.parse(res.content[0].text) as T;
}

interface Brief {
  id: string;
  title: string;
  tags?: string[];
  collections?: { id: string; name: string }[];
  favorite?: boolean;
}

test('no token, a wrong token or a GET — refused before MCP', async ({ request }) => {
  const none = await request.post('/api/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  expect(none.status()).toBe(401);
  expect(none.headers()['www-authenticate']).toContain('Bearer');

  const wrong = await request.post('/api/mcp', { headers: bearer('tr_not-a-real-token'), data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  expect(wrong.status()).toBe(401);
  expect(await wrong.json()).toEqual({ error: 'Invalid, expired or revoked token' });
  expect(wrong.headers()['www-authenticate']).toContain('error="invalid_token"');

  const user = await createUser();
  const token = await createApiToken(user.id, 'Claude (MCP)');
  const get = await request.get('/api/mcp', { headers: bearer(token) });
  expect(get.status()).toBe(405);
});

test('Claude sees the tools and searches only its user’s memories', async () => {
  const user = await createUser();
  const other = await createUser('Someone Else');
  await seedMemory(user.id, { title: 'Ramen places in Kyoto', contentText: 'A list of the best ramen shops near the station' });
  await seedMemory(other.id, { title: 'Ramen recipe of someone else' });
  const theirs = await seedMemory(other.id, { title: 'Private diary' });
  const client = await connect(await createApiToken(user.id, 'Claude (MCP)'));

  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name)).toEqual(
    expect.arrayContaining(['search', 'list_memories', 'get_memory', 'update_memory', 'add_to_collection', 'add_tags', 'list_collections', 'merge_tags']),
  );
  expect(tools.find((t) => t.name === 'delete_memories')?.annotations?.destructiveHint).toBe(true);
  expect(tools.find((t) => t.name === 'search')?.annotations?.readOnlyHint).toBe(true);
  expect(client.getInstructions()).toContain('Total Recall');

  const found = await call<{ total: number; items: Brief[] }>(client, 'search', { query: 'ramen' });
  expect(found.items.map((m) => m.title)).toEqual(['Ramen places in Kyoto']);

  // Someone else's memory doesn't exist for this token
  await expect(call(client, 'get_memory', { id: theirs.id })).rejects.toThrow('Memory not found');
  await expect(call(client, 'update_memory', { id: theirs.id, title: 'Mine now' })).rejects.toThrow('Memory not found');
  expect((await db().memory.findUniqueOrThrow({ where: { id: theirs.id } })).title).toBe('Private diary');
  // Bad input comes back as a tool error, not a crash
  await expect(call(client, 'create_collection', { name: '' })).rejects.toThrow(/A collection needs a name/);
});

test('Claude reorganizes: collections, tags, edits, a new note', async () => {
  const user = await createUser();
  const a = await seedMemory(user.id, { title: 'Trip to Lisbon' });
  const b = await seedMemory(user.id, { title: 'Porto wine cellars' });
  const keep = await seedMemory(user.id, { title: 'Tax return 2026' });
  await seedTag(user.id, a.id, 'portugal-trip');
  await seedTag(user.id, b.id, 'portugal');
  const old = await seedCollection(user.id, 'Misc');
  await db().memoryCollection.create({ data: { memoryId: keep.id, collectionId: old.id } });
  const client = await connect(await createApiToken(user.id, 'Claude (MCP)'));

  // Unsorted: the two trip memories
  const unsorted = await call<{ items: Brief[] }>(client, 'list_memories', { uncollected: true });
  expect(unsorted.items.map((m) => m.id).sort()).toEqual([a.id, b.id].sort());

  // A new collection, the memories in it, a common tag
  const travel = await call<{ id: string; name: string; emoji: string }>(client, 'create_collection', { name: 'Portugal', emoji: '🇵🇹' });
  expect(travel).toMatchObject({ name: 'Portugal', emoji: '🇵🇹' });
  await call(client, 'add_to_collection', { ids: [a.id, b.id], collectionIds: [travel.id] });
  await call(client, 'merge_tags', { from: ['portugal-trip'], into: 'portugal' });
  await call(client, 'add_tags', { ids: [a.id, b.id], tags: ['Travel'] });

  const inTravel = await call<{ items: Brief[] }>(client, 'list_memories', { collectionId: travel.id });
  expect(inTravel.items).toHaveLength(2);
  for (const m of inTravel.items) {
    expect(m.tags?.sort()).toEqual(['portugal', 'travel']);
    expect(m.collections).toEqual([{ id: travel.id, name: '🇵🇹 Portugal' }]);
  }
  const { tags } = await call<{ tags: { name: string; count: number }[] }>(client, 'list_tags');
  expect(tags).toEqual(expect.arrayContaining([{ name: 'portugal', count: 2 }, { name: 'travel', count: 2 }]));
  expect(tags.find((t) => t.name === 'portugal-trip')).toBeUndefined();

  // One memory edited: title, note, favorite; tags and collections replace the set
  const edited = await call<Brief>(client, 'update_memory', {
    id: a.id,
    title: 'Lisbon, May 2026',
    note: 'Book the tram tour',
    favorite: true,
    tags: ['travel'],
    collectionIds: [travel.id, old.id],
  });
  expect(edited).toMatchObject({ title: 'Lisbon, May 2026', favorite: true, tags: ['travel'] });
  const full = await call<{ note: string; collections: { id: string }[] }>(client, 'get_memory', { id: a.id });
  expect(full.note).toBe('Book the tram tour');
  expect(full.collections.map((c) => c.id).sort()).toEqual([travel.id, old.id].sort());

  // Out of a collection; the collection renamed, then deleted — the memories stay
  await call(client, 'remove_from_collection', { ids: [a.id], collectionId: old.id });
  await call(client, 'update_collection', { id: old.id, name: 'Paperwork', emoji: '🗂️' });
  const cols = await call<{ id: string; name: string; count: number }[]>(client, 'list_collections');
  expect(cols.map((c) => [c.name, c.count])).toEqual([
    ['Paperwork', 1],
    ['Portugal', 2],
  ]);
  await call(client, 'delete_collection', { id: old.id });
  expect(await db().memory.count({ where: { userId: user.id } })).toBe(3);

  // A note saved from the chat, straight into the collection
  const note = await call<Brief>(client, 'create_memory', { kind: 'note', title: 'Packing list', text: 'Sunscreen, adapter', collectionIds: [travel.id] });
  const row = await db().memory.findUniqueOrThrow({ where: { id: note.id }, include: { collections: true } });
  expect(row).toMatchObject({ userId: user.id, kind: 'note', title: 'Packing list', contentText: 'Sunscreen, adapter' });
  expect(row.collections.map((c) => c.collectionId)).toEqual([travel.id]);

  // Deleting: only this user's ids count
  const stranger = await seedMemory((await createUser('Stranger')).id, { title: 'Not yours' });
  expect(await call(client, 'delete_memories', { ids: [keep.id, stranger.id] })).toEqual({ deleted: 1 });
  expect(await db().memory.count({ where: { id: { in: [keep.id, stranger.id] } } })).toBe(1);
});

test('the Claude card in Settings makes a token and shows the command that connects it', async ({ page }) => {
  const user = await createUser();
  await seedMemory(user.id, { title: 'Found through Claude' });
  await signIn(page, user, '/settings');
  const card = page.locator('#settings-integrations').getByRole('group', { name: 'Claude', exact: true });
  await card.getByRole('button', { name: 'Connect', exact: true }).click();

  const reveal = page.getByRole('dialog', { name: 'Connect Claude' });
  const origin = new URL(page.url()).origin;
  const token = (await reveal.getByTestId('new-token').textContent())!.trim();
  await expect(reveal.getByTestId('claude-command')).toHaveText(
    `claude mcp add --transport http total-recall ${origin}/api/mcp --header "Authorization: Bearer ${token}"`,
  );
  await reveal.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('#settings-integrations').getByRole('list', { name: 'API tokens' })).toContainText('Claude (MCP)');

  // The token from the card works with MCP; the card shows "Connected" once used
  const client = await connect(token, origin);
  const page1 = await call<{ items: Brief[] }>(client, 'list_memories');
  expect(page1.items.map((m) => m.title)).toEqual(['Found through Claude']);
  await page.reload();
  await expect(card.getByText('Connected', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'New token' })).toBeVisible();
});
