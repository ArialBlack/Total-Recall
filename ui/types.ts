/**
 * Data models for the new UI. These are view models: the server assembles them
 * from Prisma entities (Document, Tag, Collection, ChatMessage), and screens receive them ready to render.
 */

/**
 * product — something to buy (price, store, "bought" status);
 * answer — an extended AI answer saved from search or chat.
 */
export type MemoryKind = 'link' | 'note' | 'image' | 'file' | 'product' | 'answer';

export type MemoryStatus = 'ready' | 'processing' | 'failed';

/** Where the memory came from */
export type MemorySource = 'web' | 'telegram' | 'extension' | 'android' | 'upload' | 'ai';

export interface MemoryImage {
  src: string;
  /** width / height */
  aspect?: number;
  caption?: string;
}

/**
 * What to do with a memory. The verb sets the wording:
 * watch → "To watch" / "Watched", buy → "To buy" / "Bought".
 */
export type TodoVerb = 'do' | 'watch' | 'read' | 'play' | 'listen' | 'buy' | 'visit' | 'cook';

export interface Todo {
  verb: TodoVerb;
  done: boolean;
  /** Deadline: ISO date ("2026-12-20") or date-time */
  due?: string;
  doneAt?: string;
}

export interface Product {
  price?: number;
  /** ISO 4217, e.g. "USD" */
  currency?: string;
  store?: string;
  quantity?: number;
}

/** Saved AI answer: the question, the part found in memories, and what AI added from its own knowledge / the web */
export interface Answer {
  question: string;
  /** HTML: what was found in your memories */
  fromMemory: string;
  /** HTML: what AI added beyond your memories (own knowledge, web search) */
  beyond?: string;
  sources: ChatSource[];
}

export interface Memory {
  id: string;
  kind: MemoryKind;
  title: string;
  /** Short description for the card (AI summary or the beginning of the text) */
  excerpt?: string;
  /** Full HTML content */
  content?: string;
  /** AI summary: 2–3 sentences */
  summary?: string;
  url?: string;
  /** Cover: custom image, og:image, or the photo itself */
  image?: string;
  imageAspect?: number;
  /** All photos of a multi-photo memory (the first one is the cover) */
  images?: MemoryImage[];
  fileName?: string;
  /** Where the file is served (inline for images/PDF; add ?download for an attachment) */
  fileUrl?: string;
  fileSize?: string;
  createdAt: string;
  category?: string;
  /** Category suggested by AI */
  suggestedCategory?: string;
  tags: string[];
  /** Tags suggested by AI but not yet accepted */
  suggestedTags?: string[];
  collectionIds: string[];
  /** Personal note: why it was saved, context */
  note?: string;
  status: MemoryStatus;
  /** Why processing failed (status = failed) */
  error?: string;
  favorite?: boolean;
  source?: MemorySource;
  /** Relevance in search results, 0..1 */
  score?: number;
  /** Text snippet that matched the query */
  highlight?: string;
  todo?: Todo;
  /** Who it is for (contact book): "buy this lamp — for Lena" */
  forContactIds?: string[];
  product?: Product;
  answer?: Answer;
}

/** Address book entry. In the mobile app it syncs from the phone */
export interface Contact {
  id: string;
  name: string;
  avatar?: string;
  /** "Sister", "Colleague" */
  relation?: string;
  phone?: string;
  source?: 'phone' | 'manual';
}

export interface Collection {
  id: string;
  name: string;
  emoji: string;
  description?: string;
  count: number;
  covers: string[];
  updatedAt: string;
}

export interface ChatSource {
  title: string;
  url?: string;
  /** Link to a memory in the archive */
  memoryId?: string;
}

/**
 * A chat message. `content` is light markdown: paragraphs, "- " lists, **bold**, and citations [n]
 * pointing to `sources[n - 1]`; an answer may end with a "**Beyond your memory**" part
 * (the model's own knowledge, the web).
 */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: ChatSource[];
  pending?: boolean;
  /** While the answer streams in: the web is being searched for this */
  searching?: string;
  /** The answer was saved as an "AI answer" memory: its id */
  savedAnswerId?: string;
}

/* ───────────── API contract: chat ───────────── */

/** What a chat is about: one memory, a collection, or all memories */
export interface ChatScope {
  scope: 'memory' | 'collection' | 'global';
  memoryId?: string;
  collectionId?: string;
}

/** A conversation: a memory and a collection have one; global chats — the latest unless a new one is started */
export interface ChatThread {
  conversationId: string | null;
  messages: ChatMessage[];
}

export interface ChatInput extends ChatScope {
  message: string;
  /** Global chat: continue this conversation; omitted — a new one */
  conversationId?: string;
  /**
   * The answer on the search screen (a new global conversation): the same question asked again
   * within a day gets the answer already given, without asking the model again
   */
  fromSearch?: boolean;
}

/** "Reindex everything": ready memories, and how many of them are in the search index */
export interface AiStatus {
  /** Search by meaning is set up on the server */
  enabled: boolean;
  total: number;
  indexed: number;
}

/** Server-sent events of POST /chat, in order: meta, then deltas (with searching / web), then done or error */
export type ChatEvent =
  | { type: 'meta'; conversationId: string; userMessageId: string }
  | { type: 'delta'; text: string }
  | { type: 'searching'; query: string }
  | { type: 'web'; sources: ChatSource[] }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; error: string };

export interface User {
  name: string;
  email: string;
  avatar?: string;
}

/** Settings → Profile: the user and how they sign in */
export interface Profile extends User {
  /** Has a password (changing it needs the current one); Google-only accounts may set a first one */
  hasPassword: boolean;
  /** Signs in with Google too */
  google: boolean;
  /** The server can send email ("Forgot password" works) */
  mail: boolean;
}

export interface TagStat {
  name: string;
  count: number;
}

/* ───────────── API contract: list and edit memories ───────────── */

/** Filters for a memory list (feed, favorites, collection, tag, contact) */
export interface MemoryQuery {
  kind?: MemoryKind;
  favorite?: boolean;
  collectionId?: string;
  tag?: string;
  contactId?: string;
  /** open — not done yet, done — finished, any — has a to-do */
  todo?: 'open' | 'done' | 'any';
  /** Created on or after / before (ISO) */
  from?: string;
  to?: string;
  /** In no collection (the "Unsorted" smart collection) */
  uncollected?: boolean;
  /** Never opened ("Unread links") */
  unread?: boolean;
  /** Not in this collection — candidates for "Add memories" */
  notInCollectionId?: string;
}

/* ───────────── Collections and tags ───────────── */

export interface CollectionInput {
  name?: string;
  emoji?: string;
  description?: string | null;
}

/** Header of a collection: counters over all its memories (the list itself is paged) */
export interface CollectionStats {
  counts: MemoryCounts;
  /** Photos counted by picture: an album of 6 is 6 */
  photos: number;
  /** Oldest and newest memory (ISO) */
  from?: string;
  to?: string;
}

export type SmartCollectionId = 'unsorted' | 'unread' | 'photos' | 'documents';

export interface SmartCollection {
  id: SmartCollectionId;
  title: string;
  count: number;
}

/** A tag AI suggested for a memory, waiting for the user's decision */
export interface TagSuggestion {
  memoryId: string;
  memoryTitle: string;
  tag: string;
}

/** The newest suggestions and how many there are in all */
export interface TagSuggestions {
  items: TagSuggestion[];
  total: number;
}

/* ───────────── To-dos and contacts ───────────── */

/** The to-do list: every open to-do and the latest finished ones */
export interface TodoList {
  open: Memory[];
  done: Memory[];
  /** All finished ones (`done` holds the latest of them) */
  doneTotal: number;
}

export interface TodoCounts {
  open: number;
  /** Open, with a deadline before today (in the user's time zone) */
  overdue: number;
}

/** The shopping list of a set of products (the feed's Products, a collection), not just the loaded page */
export interface ShoppingSummary {
  /** Not bought yet */
  toBuy: number;
  /** Bought: the to-do is done */
  bought: number;
  /** "Left to spend": price × quantity of what's still to buy, per currency (without a currency — USD) */
  totals: Record<string, number>;
  /** People the products to buy are for, with how many each */
  recipients: { contactId: string; toBuy: number }[];
}

export interface ContactInput {
  name?: string;
  relation?: string | null;
  phone?: string | null;
}

export interface MemoryPage {
  items: Memory[];
  /** Pass back to get the next page; null — nothing more */
  nextCursor: string | null;
}

/** Search: words of `q` in titles, text, notes, tags, sites; `#tag` — memories with that tag */
export interface SearchQuery {
  q: string;
  kind?: MemoryKind;
  collectionId?: string;
  /** Created on or after / before (ISO) */
  from?: string;
  to?: string;
  /** Results to skip: the previous page's `nextOffset` */
  offset?: number;
  limit?: number;
  /**
   * hybrid (default) — by meaning and by words together, results have a `score`;
   * words — only by words (fast, prefixes while typing: ⌘K). Pass back the `mode` of the first page.
   */
  mode?: 'hybrid' | 'words';
  /** Words only: pass back the `match` of the first page with the next ones (implies mode=words) */
  match?: 'all' | 'any';
}

export interface SearchResults {
  /**
   * Best first; `highlight` — the matched words in context, **marked**, or the passage that matched
   * by meaning; `score` (hybrid) — 0..1, the best result is 1
   */
  items: Memory[];
  total: number;
  mode: 'hybrid' | 'words';
  /** all — every word matched (or something matched by meaning); any — nothing had them all, these have some */
  match: 'all' | 'any';
  nextOffset: number | null;
}

/** Counters for the feed chips: per kind plus all and favorites */
export type MemoryCounts = Partial<Record<MemoryKind | 'all' | 'favorites', number>>;

/**
 * Partial update of a memory. Arrays replace the whole set:
 * `tags` — accepted tags (a suggested tag listed here becomes accepted),
 * `todo: null` removes the to-do.
 */
export interface MemoryPatch {
  title?: string;
  /** HTML; sanitized on the server */
  content?: string;
  note?: string;
  category?: string | null;
  favorite?: boolean;
  todo?: Todo | null;
  forContactIds?: string[];
  product?: Product | null;
  tags?: string[];
  /** Dismiss AI suggestions */
  rejectSuggestedTags?: string[];
  rejectSuggestedCategory?: boolean;
  collectionIds?: string[];
  /** The link was opened ("Unread links") */
  read?: boolean;
}

/** A new memory (POST /api/v1/memories); photos and files go alongside as multipart */
export interface NewMemory {
  kind: 'note' | 'link' | 'image' | 'file' | 'product';
  title?: string;
  /** Note body: plain text (or `content` as HTML) */
  text?: string;
  content?: string;
  url?: string;
  /** "Why does it matter?" */
  note?: string;
  collectionIds?: string[];
  tags?: string[];
  todo?: { verb: TodoVerb; due?: string };
  forContactIds?: string[];
  product?: { price?: number; currency?: string; store?: string; quantity?: number };
}

/** AI switches in Settings: what the AI does with new memories and in chat */
export interface AiSwitches {
  summary: boolean;
  tags: boolean;
  category: boolean;
  /** Text in photos and screenshots */
  ocr: boolean;
  /** Web search in chat when memories have no answer */
  web: boolean;
}

/** A personal API token in Settings → Integrations (the token itself is shown only once) */
export interface ApiTokenItem {
  id: string;
  name: string;
  /** The first characters, e.g. "tr_a1B2c3" */
  prefix: string;
  /** The app that signed in with it (the Android app); none — made by hand */
  client?: 'android';
  /** A connection made over OAuth (claude.ai): renews itself, works with MCP only */
  oauth?: boolean;
  lastUsedAt?: string;
  createdAt: string;
}

/** POST /tokens: the token — copy it now, it won't be shown again */
export interface NewApiToken {
  token: string;
  item: ApiTokenItem;
}

/** Settings → Integrations → Telegram bot */
export type TelegramStatus = {
  /** The server has the bot (TELEGRAM_BOT_SECRET and TELEGRAM_BOT_USERNAME) */
  enabled: boolean;
  /** The bot's @username, without "@" */
  bot?: string;
} & (
  | { linked: false }
  | { linked: true; username?: string; firstName?: string; linkedAt: string; memories: number }
);

/** A one-time code to send to the bot (also as a t.me link that sends it) */
export interface TelegramLinkCode {
  code: string;
  expiresAt: string;
  bot: string;
  link: string;
}

/** The user's own instructions for the AI, per kind of work */
export type InstructionKey = 'tagging' | 'categorization' | 'vision' | 'url' | 'file' | 'text';

/** The feed's own layouts (Settings → Appearance → Default feed view) */
export type FeedView = 'grid' | 'list' | 'timeline';

export interface UserSettings {
  /** IANA zone of the browser: what "today" means */
  timezone?: string;
  /** The feed opens in it; absent — grid */
  feedView?: FeedView;
  ai: AiSwitches;
  /** Only the instructions the user has set */
  instructions: Partial<Record<InstructionKey, string>>;
}

/** PATCH /settings: an instruction set to null or "" goes back to the default */
export interface SettingsPatch {
  timezone?: string;
  feedView?: FeedView;
  ai?: Partial<AiSwitches>;
  instructions?: Partial<Record<InstructionKey, string | null>>;
}

/** What a link looks like before saving it */
export interface LinkPreview {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  image?: string;
  product?: { price?: number; currency?: string; store?: string };
}
