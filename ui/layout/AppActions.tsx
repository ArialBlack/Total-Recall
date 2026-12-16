'use client';

import { createContext, useContext, useEffect, useEffectEvent } from 'react';
import type {
  AiStatus,
  ChatEvent,
  ChatInput,
  ChatScope,
  ChatThread,
  Collection,
  CollectionInput,
  Contact,
  ContactInput,
  LinkPreview,
  Memory,
  MemoryPage,
  MemoryPatch,
  MemoryQuery,
  NewApiToken,
  NewMemory,
  Profile,
  SearchQuery,
  SearchResults,
  SettingsPatch,
  ShoppingSummary,
  TelegramLinkCode,
  TelegramStatus,
  TodoList,
  UserSettings,
} from '../types';
import type { NavKey } from './AppShell';

/** Data operations on memories. Optimistic: screens update their state first, then call these. */
export interface MemoryActions {
  list: (query: MemoryQuery, cursor?: string | null) => Promise<MemoryPage>;
  update: (id: string, patch: MemoryPatch) => Promise<Memory>;
  remove: (ids: string[]) => Promise<void>;
  addToCollections: (ids: string[], collectionIds: string[]) => Promise<void>;
  addTags: (ids: string[], tags: string[]) => Promise<void>;
  create: (input: NewMemory, files?: File[]) => Promise<Memory>;
  get: (id: string) => Promise<Memory>;
  /** Retry a failed memory / reindex: read the source again */
  process: (id: string) => Promise<Memory>;
  setCover: (id: string, file: File) => Promise<Memory>;
  preview: (url: string) => Promise<LinkPreview>;
  /** The shopping list's counts and totals over the products of `query` */
  shopping: (query: MemoryQuery) => Promise<ShoppingSummary>;
}

export interface CollectionActions {
  create: (input: CollectionInput & { name: string }) => Promise<Collection>;
  update: (id: string, input: CollectionInput) => Promise<Collection>;
  remove: (id: string) => Promise<void>;
  /** Take memories out of the collection (they stay in the archive) */
  removeMemories: (id: string, memoryIds: string[]) => Promise<void>;
  /** Download URL of the collection as Markdown */
  exportUrl: (id: string) => string;
}

export interface TagActions {
  /** A name that already exists merges the two tags */
  rename: (from: string, to: string) => Promise<void>;
  merge: (from: string, into: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
  /** Accept or dismiss tags suggested by AI: these ones, or every suggestion */
  review: (action: 'accept' | 'dismiss', items: { memoryId: string; tag: string }[] | 'all') => Promise<void>;
}

export interface TodoActions {
  /** Open to-dos and the latest finished ones */
  list: (query?: { done?: boolean }) => Promise<TodoList>;
  /** To-dos with a deadline in these days (YYYY-MM-DD, both included), finished too */
  calendar: (from: string, to: string) => Promise<Memory[]>;
}

export interface ContactActions {
  create: (input: ContactInput & { name: string }) => Promise<Contact>;
  update: (id: string, input: ContactInput) => Promise<Contact>;
  remove: (id: string) => Promise<void>;
}

export interface SettingsActions {
  /** Returns the saved settings */
  update: (input: SettingsPatch) => Promise<UserSettings>;
  /** "Reindex everything": all memories go through AI again (unchanged ones are skipped) */
  reindex: () => Promise<AiStatus>;
  /** How many memories are in the search index */
  aiStatus: () => Promise<AiStatus>;
  /** A personal API token (the extension, scripts): the token itself comes back only here */
  createToken: (name: string) => Promise<NewApiToken>;
  /** The token stops working at once */
  revokeToken: (id: string) => Promise<void>;
}

/** Settings → Profile and Account */
export interface AccountActions {
  updateProfile: (input: { name: string }) => Promise<Profile>;
  uploadAvatar: (file: File) => Promise<Profile>;
  removeAvatar: () => Promise<Profile>;
  /** `current` is needed when the account has a password; other devices are signed out */
  changePassword: (input: { current?: string; password: string }) => Promise<Profile>;
  /** Everything goes; then the app leaves for the sign-in page */
  deleteAccount: (input: { confirm: 'delete'; password?: string }) => Promise<void>;
}

export interface TelegramActions {
  status: () => Promise<TelegramStatus>;
  /** A one-time code for the bot (the previous one stops working) */
  createCode: () => Promise<TelegramLinkCode>;
  unlink: () => Promise<void>;
}

export interface ChatActions {
  /** The conversation so far (the global chat: the latest one, or `conversationId`) */
  thread: (scope: ChatScope & { conversationId?: string }) => Promise<ChatThread>;
  /**
   * Ask: `onEvent` gets the streamed answer (meta, deltas, searching / web, done or error).
   * Resolves when the stream ends; rejects if the question wasn't accepted (limit, no AI…).
   */
  send: (input: ChatInput, onEvent: (e: ChatEvent) => void, signal?: AbortSignal) => Promise<void>;
  /** "Save answer": the answer becomes an "AI answer" memory (saved already — the same one) */
  saveAnswer: (messageId: string) => Promise<{ id: string }>;
  /** "Ask again with fresh data" on a saved answer: the memory with its new answer */
  refreshAnswer: (id: string) => Promise<Memory>;
}

export interface SearchActions {
  run: (query: SearchQuery) => Promise<SearchResults>;
  /** Recent searches: a search the user ran goes on top */
  remember: (q: string) => Promise<void>;
  clear: () => Promise<void>;
}

/**
 * App-level actions. The Next.js app provides them (router.push, signOut, REST calls);
 * in Storybook there is no provider and screens use their own callbacks and local state.
 * Explicit props on a screen (onNavigate, onOpenMemory) win over these.
 */
export interface AppActions {
  navigate?: (key: NavKey, id?: string) => void;
  openMemory?: (id: string) => void;
  signOut?: () => void;
  /** Re-render the current page with fresh server data */
  refresh?: () => void;
  memories?: MemoryActions;
  collections?: CollectionActions;
  tags?: TagActions;
  todos?: TodoActions;
  contacts?: ContactActions;
  settings?: SettingsActions;
  account?: AccountActions;
  telegram?: TelegramActions;
  search?: SearchActions;
  chat?: ChatActions;
  /** A save failed: show it to the user */
  reportError?: (message: string) => void;
}

const AppActionsContext = createContext<AppActions>({});

export const AppActionsProvider = AppActionsContext.Provider;

export function useAppActions(): AppActions {
  return useContext(AppActionsContext);
}

/**
 * Navigation for a screen: its own props (stories) win, otherwise the app's router actions.
 * Works inside and outside <AppFrame>.
 */
export function useNav(p: { onNavigate?: (key: NavKey, id?: string) => void; onOpenMemory?: (id: string) => void } = {}) {
  const a = useAppActions();
  return {
    navigate: (key: NavKey, id?: string) => (p.onNavigate ?? a.navigate)?.(key, id),
    openMemory: (id: string) => (p.onOpenMemory ?? a.openMemory)?.(id),
  };
}

/**
 * Fire-and-forget save for optimistic UI: errors go to reportError.
 * Returns undefined in Storybook (no memory actions).
 */
export function useMemorySave() {
  const { memories, reportError } = useAppActions();
  return (run: (m: MemoryActions) => Promise<unknown>) => {
    if (!memories) return;
    run(memories).catch((e: unknown) => reportError?.(e instanceof Error ? e.message : 'Could not save'));
  };
}

/** URL of a navigation target — shared by the app router and links */
export function hrefFor(key: NavKey, id?: string): string {
  switch (key) {
    case 'home':
      return '/';
    case 'memory':
      return `/m/${id}`;
    case 'collection':
      return `/collections/${id}`;
    case 'smart':
      return `/collections/smart/${id}`;
    case 'search':
      return id ? `/search?q=${encodeURIComponent(id)}` : '/search';
    default:
      return `/${key}`;
  }
}

/* ───────────── New memories and processing ───────────── */

const CREATED = 'tr:memory-created';

/** Tell open lists (the feed) about a memory that was just created */
export function announceCreated(memory: Memory) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<Memory>(CREATED, { detail: memory }));
}

export function useMemoryCreated(onCreated: (m: Memory) => void) {
  const handle = useEffectEvent(onCreated);
  useEffect(() => {
    const listener = (e: Event) => handle((e as CustomEvent<Memory>).detail);
    window.addEventListener(CREATED, listener);
    return () => window.removeEventListener(CREATED, listener);
  }, []);
}

/**
 * While some memories are being processed, ask the server about them every couple of seconds
 * and hand back the fresh versions (a card turns from "processing" into a ready one by itself).
 */
export function useProcessingPoll(ids: string[], onUpdate: (m: Memory) => void, intervalMs = 2000) {
  const { memories } = useAppActions();
  const update = useEffectEvent(onUpdate);
  const key = ids.slice(0, 20).join(',');
  useEffect(() => {
    if (!memories || !key) return;
    let stopped = false;
    const timer = setInterval(async () => {
      const fresh = await Promise.all(key.split(',').map((id) => memories.get(id).catch(() => null)));
      if (stopped) return;
      for (const m of fresh) if (m && m.status !== 'processing') update(m);
    }, intervalMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [memories, key, intervalMs]);
}
