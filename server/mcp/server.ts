import 'server-only';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Collection, Memory } from '@/ui/types';
import { HttpError } from '../errors';
import { htmlToText } from '../html';
import { createMemory } from '../services/capture';
import { createCollection, deleteCollection, listCollections, removeFromCollection, updateCollection } from '../services/collections';
import { addTags, addToCollections, deleteMemories, getMemory, id, kinds, listMemories, productSchema, updateMemory, verbs, due } from '../services/memories';
import { listCategories } from '../services/categories';
import { searchMemories } from '../services/search';
import { deleteTag, listTags, mergeTags, renameTag } from '../services/tags';

/**
 * The MCP server: the user's memories as tools for an AI assistant (Claude Code, Claude Desktop…).
 * One server per request (stateless), bound to the user of the API token. Tools wrap the same
 * services as /api/v1, so the rules (ownership, validation, AI re-enrichment) are the same.
 * Answers are compact JSON: no cover or thumbnail URLs, long text cut — the model's context is precious.
 */

const INSTRUCTIONS = `Total Recall is the user's personal memory: links, notes, photos, files, products, saved AI answers.
Each memory has a kind, title, tags, an optional category, collections (folders; one memory may be in several), a personal note, maybe a to-do.
- Find things with \`search\` (words and meaning, any language); browse with \`list_memories\` (filters: collection, tag, kind, unsorted…).
- Read one memory in full with \`get_memory\`.
- Organize: \`update_memory\` for one memory; \`add_to_collection\`, \`remove_from_collection\`, \`add_tags\` for many at once; collections and tags have their own tools.
- Before reorganizing, look at \`list_collections\` and \`list_tags\` so you reuse what exists.
- Deleting memories is permanent: confirm with the user first.`;

const TEXT_LIMIT = 20_000;
const EXCERPT_LIMIT = 300;

const cut = (s: string | undefined, max: number) => (s && s.length > max ? `${s.slice(0, max)}…` : s);

/** A tool's answer: JSON text */
const json = (data: unknown): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }] });

/** Errors the user can act on become the tool's error text; anything else is logged */
function failure(e: unknown): CallToolResult {
  let text: string;
  if (e instanceof HttpError) text = e.message;
  else if (e instanceof z.ZodError) text = `Invalid input: ${e.issues.map((i) => `${i.path.join('.') || 'input'} — ${i.message}`).join('; ')}`;
  else {
    console.error('[mcp]', e);
    text = 'Something went wrong on the server';
  }
  return { isError: true, content: [{ type: 'text', text }] };
}

/** Runs a tool body, turning thrown errors into an error result */
const run =
  <A>(fn: (args: A) => Promise<unknown>) =>
  async (args: A): Promise<CallToolResult> => {
    try {
      return json(await fn(args));
    } catch (e) {
      return failure(e);
    }
  };

type Names = Map<string, string>;

async function collectionNames(userId: string): Promise<Names> {
  return new Map((await listCollections(userId)).map((c) => [c.id, `${c.emoji} ${c.name}`]));
}

/** A memory in a list: enough to recognize and organize it */
function brief(m: Memory, names: Names) {
  return {
    id: m.id,
    kind: m.kind,
    title: m.title,
    url: m.url,
    created: m.createdAt.slice(0, 10),
    ...(m.highlight ? { match: cut(m.highlight, EXCERPT_LIMIT) } : { excerpt: cut(m.excerpt, EXCERPT_LIMIT) }),
    category: m.category,
    tags: m.tags.length ? m.tags : undefined,
    collections: m.collectionIds.length ? m.collectionIds.map((c) => ({ id: c, name: names.get(c) })) : undefined,
    favorite: m.favorite || undefined,
    todo: m.todo,
    status: m.status === 'ready' ? undefined : m.status,
  };
}

/** One memory in full: the text as plain text, AI suggestions, the product */
function full(m: Memory, names: Names) {
  const text = m.content ? htmlToText(m.content) : undefined;
  return {
    ...brief(m, names),
    excerpt: undefined,
    summary: m.summary,
    note: m.note,
    text: cut(text, TEXT_LIMIT),
    textTruncated: text && text.length > TEXT_LIMIT ? true : undefined,
    fileName: m.fileName,
    photos: m.images?.length || undefined,
    product: m.product,
    answer: m.answer && { question: m.answer.question, sources: m.answer.sources },
    suggestedTags: m.suggestedTags,
    suggestedCategory: m.suggestedCategory,
    source: m.source,
    error: m.error,
  };
}

const collectionOut = (c: Collection) => ({ id: c.id, name: c.name, emoji: c.emoji, description: c.description, count: c.count });

const ids = z.array(id).min(1).max(500);
const kind = z.enum(kinds);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const todo = z.object({ verb: z.enum(verbs), done: z.boolean().default(false), due: due.optional() });

const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
const edits = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const destroys = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

export function createMcpServer(userId: string): McpServer {
  const server = new McpServer({ name: 'total-recall', version: '1.0.0' }, { instructions: INSTRUCTIONS });

  /* ───────────── Reading ───────────── */

  server.registerTool(
    'search',
    {
      title: 'Search memories',
      description:
        'Search the memories by words and by meaning (hybrid: full-text + semantic), best first. "#tag" alone lists the memories with that tag. Returns { items, total, nextOffset }.',
      inputSchema: {
        query: z.string().trim().min(1).max(500).describe('What to look for, in any language'),
        kind: kind.optional(),
        collectionId: id.optional().describe('Only within this collection'),
        from: date.optional().describe('Saved on or after (YYYY-MM-DD)'),
        to: date.optional().describe('Saved before (YYYY-MM-DD)'),
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).max(10_000).default(0),
      },
      annotations: readOnly,
    },
    run(async ({ query, ...rest }) => {
      const [res, names] = await Promise.all([searchMemories(userId, { q: query, ...rest }), collectionNames(userId)]);
      return { total: res.total, nextOffset: res.nextOffset, items: res.items.map((m) => brief(m, names)) };
    }),
  );

  server.registerTool(
    'list_memories',
    {
      title: 'List memories',
      description:
        'Browse memories newest first, with filters. Use `uncollected: true` for memories in no collection ("Unsorted"). Pass `cursor` from the previous page to continue.',
      inputSchema: {
        kind: kind.optional(),
        collectionId: id.optional(),
        notInCollectionId: id.optional(),
        tag: z.string().min(1).max(60).optional(),
        favorite: z.boolean().optional(),
        uncollected: z.boolean().optional().describe('Only memories in no collection'),
        unread: z.boolean().optional().describe('Only links never opened'),
        todo: z.enum(['open', 'done', 'any']).optional(),
        from: date.optional(),
        to: date.optional(),
        limit: z.number().int().min(1).max(100).default(40),
        cursor: z.string().max(64).optional(),
      },
      annotations: readOnly,
    },
    run(async ({ limit, cursor, ...query }) => {
      const [page, names] = await Promise.all([listMemories(userId, query, { cursor, limit }), collectionNames(userId)]);
      return { nextCursor: page.nextCursor, items: page.items.map((m) => brief(m, names)) };
    }),
  );

  server.registerTool(
    'get_memory',
    {
      title: 'Read a memory',
      description: 'One memory in full: its text (plain, up to 20 000 characters), summary, note, tags, collections, AI suggestions.',
      inputSchema: { id },
      annotations: readOnly,
    },
    run(async ({ id }) => {
      const [m, names] = await Promise.all([getMemory(userId, id), collectionNames(userId)]);
      if (!m) throw new HttpError(404, 'Memory not found');
      return full(m, names);
    }),
  );

  server.registerTool(
    'list_collections',
    { title: 'List collections', description: 'All collections in the user’s order, with memory counts.', annotations: readOnly },
    run(async () => (await listCollections(userId)).map(collectionOut)),
  );

  server.registerTool(
    'list_tags',
    { title: 'List tags', description: 'All tags with the number of memories, most used first. Also the categories in use.', annotations: readOnly },
    run(async () => {
      const [tags, categories] = await Promise.all([listTags(userId), listCategories(userId)]);
      return { tags, categories };
    }),
  );

  /* ───────────── Editing memories ───────────── */

  server.registerTool(
    'update_memory',
    {
      title: 'Edit a memory',
      description:
        'Change one memory. Only the fields given change. `tags` and `collectionIds` REPLACE the whole set (read the memory first to keep what it has). `content` is HTML and replaces the body. `todo: null` removes the to-do, `category: null` clears it.',
      inputSchema: {
        id,
        title: z.string().max(500).optional(),
        note: z.string().max(10_000).optional().describe('The user’s personal note on it'),
        content: z.string().max(2_000_000).optional().describe('New body as HTML (notes mostly)'),
        category: z.string().trim().min(1).max(80).nullable().optional(),
        favorite: z.boolean().optional(),
        tags: z.array(z.string().max(60)).max(100).optional(),
        collectionIds: z.array(id).max(200).optional(),
        todo: todo.nullable().optional(),
        product: productSchema.nullable().optional(),
      },
      annotations: edits,
    },
    run(async ({ id, ...patch }) => {
      const [m, names] = await Promise.all([updateMemory(userId, id, patch), collectionNames(userId)]);
      return brief(m, names);
    }),
  );

  server.registerTool(
    'create_memory',
    {
      title: 'Save a memory',
      description: 'Save a new note (text) or link (URL; the page is fetched and processed in the background).',
      inputSchema: {
        kind: z.enum(['note', 'link']),
        title: z.string().max(500).optional(),
        text: z.string().max(200_000).optional().describe('The note’s text (plain text)'),
        url: z.string().max(4000).optional().describe('For a link'),
        note: z.string().max(10_000).optional(),
        tags: z.array(z.string().max(60)).max(50).optional(),
        collectionIds: z.array(id).max(50).optional(),
      },
      annotations: { ...edits, openWorldHint: true },
    },
    run(async (input) => {
      const [m, names] = await Promise.all([createMemory(userId, input, [], 'extension'), collectionNames(userId)]);
      return brief(m, names);
    }),
  );

  server.registerTool(
    'add_to_collection',
    {
      title: 'Add memories to collections',
      description: 'Adds many memories to one or more collections; what they are already in stays.',
      inputSchema: { ids, collectionIds: z.array(id).min(1).max(50) },
      annotations: edits,
    },
    run(async ({ ids, collectionIds }) => {
      await addToCollections(userId, ids, collectionIds);
      return { ok: true };
    }),
  );

  server.registerTool(
    'remove_from_collection',
    {
      title: 'Take memories out of a collection',
      description: 'The memories stay in the archive and in their other collections.',
      inputSchema: { ids, collectionId: id },
      annotations: edits,
    },
    run(async ({ ids, collectionId }) => {
      await removeFromCollection(userId, collectionId, ids);
      return { ok: true };
    }),
  );

  server.registerTool(
    'add_tags',
    {
      title: 'Tag memories',
      description: 'Adds tags to many memories; their other tags stay. Tags are lowercased, spaces become dashes.',
      inputSchema: { ids, tags: z.array(z.string().max(60)).min(1).max(50) },
      annotations: edits,
    },
    run(async ({ ids, tags }) => {
      await addTags(userId, ids, tags);
      return { ok: true };
    }),
  );

  server.registerTool(
    'delete_memories',
    {
      title: 'Delete memories',
      description: 'Deletes memories with their files, for good. Ask the user before calling it.',
      inputSchema: { ids },
      annotations: destroys,
    },
    run(async ({ ids }) => ({ deleted: await deleteMemories(userId, ids) })),
  );

  /* ───────────── Collections ───────────── */

  const emoji = z.string().max(16).describe('One emoji');

  server.registerTool(
    'create_collection',
    {
      title: 'Create a collection',
      inputSchema: { name: z.string().max(80), emoji: emoji.optional(), description: z.string().max(500).optional() },
      annotations: edits,
    },
    run(async (input) => collectionOut(await createCollection(userId, input))),
  );

  server.registerTool(
    'update_collection',
    {
      title: 'Rename or describe a collection',
      inputSchema: { id, name: z.string().max(80).optional(), emoji: emoji.optional(), description: z.string().max(500).nullable().optional() },
      annotations: edits,
    },
    run(async ({ id, ...input }) => collectionOut(await updateCollection(userId, id, input))),
  );

  server.registerTool(
    'delete_collection',
    {
      title: 'Delete a collection',
      description: 'Deletes the collection only: its memories stay in the archive.',
      inputSchema: { id },
      annotations: destroys,
    },
    run(async ({ id }) => {
      await deleteCollection(userId, id);
      return { ok: true };
    }),
  );

  /* ───────────── Tags ───────────── */

  const tag = z.string().min(1).max(60);

  server.registerTool(
    'rename_tag',
    {
      title: 'Rename a tag',
      description: 'Renames a tag on every memory. Renaming to an existing tag merges the two.',
      inputSchema: { from: tag, to: tag },
      annotations: edits,
    },
    run(async ({ from, to }) => {
      await renameTag(userId, from, to);
      return { ok: true };
    }),
  );

  server.registerTool(
    'merge_tags',
    {
      title: 'Merge tags',
      description: 'Moves every memory of each `from` tag to `into` and deletes the `from` tags.',
      inputSchema: { from: z.array(tag).min(1).max(50), into: tag },
      annotations: edits,
    },
    run(async ({ from, into }) => {
      for (const name of from) await mergeTags(userId, name, into);
      return { ok: true };
    }),
  );

  server.registerTool(
    'delete_tag',
    {
      title: 'Delete a tag',
      description: 'Removes the tag from every memory; the memories stay.',
      inputSchema: { name: tag },
      annotations: destroys,
    },
    run(async ({ name }) => {
      await deleteTag(userId, name);
      return { ok: true };
    }),
  );

  return server;
}
