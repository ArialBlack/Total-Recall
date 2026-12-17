import {
  announceCreated,
  type AccountActions,
  type ChatActions,
  type CollectionActions,
  type ContactActions,
  type MemoryActions,
  type SearchActions,
  type SettingsActions,
  type TagActions,
  type TelegramActions,
  type TodoActions,
} from '@/ui/layout/AppActions';
import type {
  AiStatus,
  ChatEvent,
  ChatThread,
  Collection,
  Contact,
  LinkPreview,
  Memory,
  MemoryPage,
  MemoryQuery,
  NewApiToken,
  NewMemory,
  Profile,
  SearchResults,
  ShoppingSummary,
  TelegramLinkCode,
  TelegramStatus,
  TodoList,
  UserSettings,
} from '@/ui/types';

/** Thin client for /api/v1 — the same API the extension, bot and mobile app use */
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    // FormData sets its own multipart content type
    headers: typeof init?.body === 'string' ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; issues?: { message?: string }[] } | null;
    throw Object.assign(new Error(body?.error ?? `Request failed (${res.status})`), { issues: body?.issues });
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

function qs(query: MemoryQuery, cursor?: string | null) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) p.set(k, String(v));
  if (cursor) p.set('cursor', cursor);
  return p.toString();
}

export function memoryApi(onChange: () => void): MemoryActions {
  const changed = <T>(p: Promise<T>) => p.then((r) => (onChange(), r));
  return {
    list: (query, cursor) => api<MemoryPage>(`/memories?${qs(query, cursor)}`),
    update: (id, patch) =>
      // Collections and to-dos show up in the frame (sidebar counters) — refresh it
      (patch.collectionIds || patch.todo !== undefined ? changed : <T>(p: Promise<T>) => p)(
        api<Memory>(`/memories/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      ),
    remove: (ids) =>
      changed(
        ids.length === 1
          ? api<void>(`/memories/${ids[0]}`, { method: 'DELETE' })
          : api<void>('/memories/bulk', { method: 'POST', body: JSON.stringify({ action: 'delete', ids }) }).then(() => undefined),
      ),
    addToCollections: (ids, collectionIds) =>
      changed(api('/memories/bulk', { method: 'POST', body: JSON.stringify({ action: 'addToCollections', ids, collectionIds }) })).then(
        () => undefined,
      ),
    addTags: (ids, tags) =>
      api('/memories/bulk', { method: 'POST', body: JSON.stringify({ action: 'addTags', ids, tags }) }).then(() => undefined),
    create: async (input: NewMemory, files: File[] = []) => {
      let body: string | FormData = JSON.stringify(input);
      if (files.length) {
        body = new FormData();
        body.set('data', JSON.stringify(input));
        for (const f of files) body.append('files', f, f.name);
      }
      const memory = await changed(api<Memory>('/memories', { method: 'POST', body }));
      announceCreated(memory);
      return memory;
    },
    get: (id) => api<Memory>(`/memories/${id}`),
    process: (id) => api<Memory>(`/memories/${id}/process`, { method: 'POST' }),
    setCover: (id, file) => {
      const body = new FormData();
      body.append('files', file, file.name);
      return api<Memory>(`/memories/${id}/cover`, { method: 'PUT', body });
    },
    preview: (url) => api<LinkPreview>(`/preview?url=${encodeURIComponent(url)}`),
    shopping: (query) => api<ShoppingSummary>(`/shopping?${qs(query)}`),
  };
}

/** Every change shows up in the sidebar or the screen's server data — refresh after it */
export function collectionApi(onChange: () => void): CollectionActions {
  const changed = <T>(p: Promise<T>) => p.then((r) => (onChange(), r));
  const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });
  return {
    create: (input) => changed(api<Collection>('/collections', json('POST', input))),
    update: (id, input) => changed(api<Collection>(`/collections/${id}`, json('PATCH', input))),
    remove: (id) => changed(api<void>(`/collections/${id}`, { method: 'DELETE' })),
    removeMemories: (id, memoryIds) =>
      changed(api('/memories/bulk', json('POST', { action: 'removeFromCollection', ids: memoryIds, collectionId: id }))).then(() => undefined),
    exportUrl: (id) => `/api/v1/collections/${id}/export`,
  };
}

export function todoApi(): TodoActions {
  return {
    list: (query = {}) => api<TodoList>(`/todos${query.done ? '?done=true' : ''}`),
    calendar: (from, to) => api<Memory[]>(`/todos/calendar?from=${from}&to=${to}`),
  };
}

/** Contacts are in the frame data (pickers, cards) — refresh after a change */
export function contactApi(onChange: () => void): ContactActions {
  const changed = <T>(p: Promise<T>) => p.then((r) => (onChange(), r));
  const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });
  return {
    create: (input) => changed(api<Contact>('/contacts', json('POST', input))),
    update: (id, input) => changed(api<Contact>(`/contacts/${id}`, json('PATCH', input))),
    remove: (id) => changed(api<void>(`/contacts/${id}`, { method: 'DELETE' })),
  };
}

/** The saved zone changes the server's "today" (to-do counters) — refresh after it */
export function settingsApi(onChange: () => void): SettingsActions {
  return {
    update: async (input) => {
      const saved = await api<UserSettings>('/settings', { method: 'PATCH', body: JSON.stringify(input) });
      if (input.timezone !== undefined) onChange();
      return saved;
    },
    reindex: () => api<AiStatus>('/ai/reindex', { method: 'POST' }),
    aiStatus: () => api<AiStatus>('/ai/status'),
    createToken: (name) => api<NewApiToken>('/tokens', { method: 'POST', body: JSON.stringify({ name }) }),
    revokeToken: (id) => api<void>(`/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}

/** Forms show the reason ("Use at least 8 characters"), not "Invalid request" */
const withReason = <T>(p: Promise<T>) =>
  p.catch((e: Error & { issues?: { message?: string }[] }) => {
    throw e.issues?.[0]?.message ? new Error(e.issues[0].message) : e;
  });

export function accountApi(onChange: () => void): AccountActions {
  // Name and picture are in the frame too (the user menu)
  const changed = <T>(p: Promise<T>) => withReason(p).then((r) => (onChange(), r));
  return {
    updateProfile: (input) => changed(api<Profile>('/me', { method: 'PATCH', body: JSON.stringify(input) })),
    uploadAvatar: (file) => {
      const form = new FormData();
      form.append('files', file);
      return changed(api<Profile>('/me/avatar', { method: 'POST', body: form }));
    },
    removeAvatar: () => changed(api<Profile>('/me/avatar', { method: 'DELETE' })),
    changePassword: (input) => withReason(api<Profile>('/me/password', { method: 'POST', body: JSON.stringify(input) })),
    deleteAccount: async (input) => {
      await withReason(api<void>('/me', { method: 'DELETE', body: JSON.stringify(input) }));
      // A full load on purpose: nothing of the deleted account stays in the page's memory
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login?notice=account-deleted');
    },
  };
}

export function telegramApi(): TelegramActions {
  return {
    status: () => api<TelegramStatus>('/telegram'),
    createCode: () => api<TelegramLinkCode>('/telegram/code', { method: 'POST' }),
    unlink: () => api<void>('/telegram', { method: 'DELETE' }),
  };
}

export function chatApi(): ChatActions {
  return {
    thread: (scope) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(scope)) if (v) p.set(k, String(v));
      return api<ChatThread>(`/chat?${p}`);
    },
    send: async (input, onEvent, signal) => {
      const res = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Request failed (${res.status})`);
      }
      // Server-sent events: "event: <type>\ndata: <json>\n\n"
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let end: number;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const type = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (type && data) onEvent({ type, ...JSON.parse(data) } as ChatEvent);
        }
      }
    },
    saveAnswer: (messageId) => api<{ id: string }>('/answers', { method: 'POST', body: JSON.stringify({ messageId }) }),
    refreshAnswer: (id) => api<Memory>(`/answers/${id}/refresh`, { method: 'POST' }),
  };
}

export function searchApi(): SearchActions {
  return {
    run: (query) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') p.set(k, String(v));
      return api<SearchResults>(`/search?${p}`);
    },
    remember: (q) => api('/search/recent', { method: 'POST', body: JSON.stringify({ q }) }),
    clear: () => api('/search/recent', { method: 'DELETE' }),
  };
}

export function tagApi(onChange: () => void): TagActions {
  const changed = <T>(p: Promise<T>) => p.then((r) => (onChange(), r));
  const tag = (name: string) => `/tags/${encodeURIComponent(name)}`;
  return {
    rename: (from, to) => changed(api<void>(tag(from), { method: 'PATCH', body: JSON.stringify({ name: to }) })),
    merge: (from, into) => changed(api<void>(`${tag(from)}/merge`, { method: 'POST', body: JSON.stringify({ into }) })),
    remove: (name) => changed(api<void>(tag(name), { method: 'DELETE' })),
    review: (action, items) =>
      changed(api<void>('/tag-suggestions', { method: 'POST', body: JSON.stringify(items === 'all' ? { action, all: true } : { action, items }) })),
  };
}
