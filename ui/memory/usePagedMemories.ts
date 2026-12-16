'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Memory, MemoryCounts, MemoryKind, MemoryQuery } from '../types';
import { useAppActions, useProcessingPoll } from '../layout/AppActions';

export type KindFilter = MemoryKind | 'all' | 'favorites';

/** A loaded list for one filter: ids in order and where to continue */
interface Loaded {
  ids: string[];
  cursor: string | null;
}

export function filterQuery(kind: KindFilter): MemoryQuery {
  if (kind === 'all') return {};
  if (kind === 'favorites') return { favorite: true };
  return { kind };
}

function matches(m: Memory, kind: KindFilter) {
  return kind === 'all' ? true : kind === 'favorites' ? !!m.favorite : m.kind === kind;
}

/**
 * A paged memory list with type chips (feed, favorites, a collection).
 * Memories by id + one loaded list per filter. "all" comes from the server page;
 * once it is complete (no cursor) the other filters are computed from it, otherwise
 * a filter loads its own pages. In Storybook (no loader) `memories` is everything.
 */
export function usePagedMemories({
  memories,
  nextCursor = null,
  counts: initialCounts,
  baseQuery = {},
  kind,
}: {
  memories: Memory[];
  nextCursor?: string | null;
  counts?: MemoryCounts;
  baseQuery?: MemoryQuery;
  kind: KindFilter;
}) {
  const { memories: loader } = useAppActions();
  const [store, setStore] = useState<Record<string, Memory>>(() => Object.fromEntries(memories.map((m) => [m.id, m])));
  const [lists, setLists] = useState<Partial<Record<KindFilter, Loaded>>>(() => ({
    all: { ids: memories.map((m) => m.id), cursor: loader ? nextCursor : null },
  }));
  const [fetching, setFetching] = useState(false);
  const all = lists.all!;
  const derived = !loader || all.cursor === null || kind === 'all';
  const current: Loaded | undefined = derived
    ? { ids: all.ids.filter((id) => store[id] && matches(store[id], kind)), cursor: kind === 'all' ? all.cursor : null }
    : lists[kind];
  const items = (current?.ids ?? []).map((id) => store[id]).filter(Boolean);

  const [countState, setCounts] = useState<MemoryCounts | undefined>(initialCounts);
  const counts = useMemo<MemoryCounts>(() => {
    if (countState) return countState;
    const c: MemoryCounts = { all: 0, favorites: 0 };
    for (const id of all.ids) {
      const m = store[id];
      if (!m) continue;
      c[m.kind] = (c[m.kind] ?? 0) + 1;
      c.all! += 1;
      if (m.favorite) c.favorites! += 1;
    }
    return c;
  }, [countState, all.ids, store]);
  /** Adjust server counters after a local change (no-op when counting locally) */
  const bump = (by: number, keys: (keyof MemoryCounts)[]) =>
    setCounts((c) => {
      if (!c) return c;
      const next = { ...c };
      for (const k of keys) next[k] = Math.max(0, (next[k] ?? 0) + by);
      return next;
    });

  const merge = (list: Memory[]) => setStore((s) => ({ ...s, ...Object.fromEntries(list.map((m) => [m.id, m])) }));
  const patch = (ids: string[], fn: (m: Memory) => Memory) =>
    setStore((s) => ({ ...s, ...Object.fromEntries(ids.filter((id) => s[id]).map((id) => [id, fn(s[id])])) }));

  /** Take memories out of every list (deleted, or removed from this collection) and fix the counters */
  const drop = (ids: string[]) => {
    for (const id of ids) {
      const m = store[id];
      if (m) bump(-1, ['all', m.kind, ...(m.favorite ? (['favorites'] as const) : [])]);
    }
    setLists((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v && { ...v, ids: v.ids.filter((id) => !ids.includes(id)) }])));
    setStore((s) => Object.fromEntries(Object.entries(s).filter(([id]) => !ids.includes(id))));
  };

  /** A new memory at the top of "all" and of its type's list */
  const prepend = (m: Memory) => {
    if (store[m.id]) return;
    merge([m]);
    setLists((l) => ({
      ...l,
      all: { ...l.all!, ids: [m.id, ...l.all!.ids] },
      ...(l[m.kind] ? { [m.kind]: { ...l[m.kind]!, ids: [m.id, ...l[m.kind]!.ids] } } : {}),
    }));
    bump(1, ['all', m.kind]);
  };

  // A filter that isn't covered by the loaded "all" list: fetch its first page
  useEffect(() => {
    if (derived || lists[kind] || !loader) return;
    let cancelled = false;
    setFetching(true);
    loader
      .list({ ...baseQuery, ...filterQuery(kind) })
      .then((page) => {
        if (cancelled) return;
        merge(page.items);
        setLists((l) => ({ ...l, [kind]: { ids: page.items.map((m) => m.id), cursor: page.nextCursor } }));
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setFetching(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, derived]);

  const loadMore = async () => {
    if (!loader || !current?.cursor) return;
    const key: KindFilter = kind === 'all' || derived ? 'all' : kind;
    setFetching(true);
    try {
      const page = await loader.list({ ...baseQuery, ...filterQuery(key) }, current.cursor);
      merge(page.items);
      setLists((l) => {
        const prev = l[key] ?? { ids: [], cursor: null };
        const ids = [...prev.ids, ...page.items.map((m) => m.id).filter((id) => !prev.ids.includes(id))];
        return { ...l, [key]: { ids, cursor: page.nextCursor } };
      });
    } finally {
      setFetching(false);
    }
  };

  // Cards in processing turn ready (or failed) by themselves
  useProcessingPoll(
    Object.values(store)
      .filter((m) => m.status === 'processing')
      .map((m) => m.id),
    (m) => merge([m])
  );

  return {
    store,
    items,
    /** Ids of the loaded "all" list */
    allIds: all.ids,
    /** More to load for the current filter (in Storybook — always, the button is a mock) */
    hasMore: loader ? !!current?.cursor : true,
    loading: fetching && !current,
    fetching,
    counts,
    bump,
    merge,
    patch,
    drop,
    prepend,
    loadMore,
  };
}
