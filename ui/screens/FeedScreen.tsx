'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckSquare, Inbox, Plus, Star } from 'lucide-react';
import type { Memory, MemoryCounts, MemoryQuery } from '../types';
import { AppFrame, useFrame, type AppData } from '../layout/AppFrame';
import { Page } from '../layout/AppShell';
import type { NavKey } from '../layout/AppShell';
import { useAppActions, useMemoryCreated, useNav } from '../layout/AppActions';
import { QuickCapture, type CaptureDraft } from '../memory/QuickCapture';
import { MemoryCollection, ViewSwitcher, viewsFor, type ViewMode } from '../memory/MemoryCollection';
import { MemoryCardSkeleton } from '../memory/MemoryCard';
import { filterQuery, usePagedMemories, type KindFilter } from '../memory/usePagedMemories';
import { MemorySelection, useCardActions } from '../memory/MemorySelection';
import { kindMeta, kindOrder } from '../memory/kind';
import { Chip, EmptyState } from '../primitives/Display';
import { Button, IconButton } from '../primitives/Button';
import { plural } from '../lib/format';
import { cn } from '../lib/cn';
import { useClientNow } from '../lib/client-now';

export interface FeedScreenProps {
  data: AppData;
  /** The first page (in the app) or all memories (stories) */
  memories: Memory[];
  /** Cursor of the next page; null or absent — `memories` is everything */
  nextCursor?: string | null;
  /** Counters for the chips over the whole archive (otherwise counted from `memories`) */
  counts?: MemoryCounts;
  /** Base filter of this list, e.g. favorites — used when loading more */
  query?: MemoryQuery;
  stats?: { total: number; thisWeek: number };
  /** Show skeletons while loading */
  loading?: boolean;
  /** Pre-selected type filter: each type has its own layout (photos — a wall, shopping — a list) */
  initialKind?: KindFilter;
  initialView?: ViewMode;
  initialSelecting?: boolean;
  title?: string;
  active?: NavKey;
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
}

const todayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', day: 'numeric', month: 'long' });

function greeting(d: Date) {
  const h = d.getHours();
  if (h < 6) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function FeedScreen(props: FeedScreenProps) {
  return (
    <AppFrame
      data={props.data}
      active={props.active ?? 'home'}
      mobileTitle={props.title ?? 'Feed'}
      onNavigate={props.onNavigate}
      onOpenMemory={props.onOpenMemory}
    >
      <FeedContent {...props} />
    </AppFrame>
  );
}

function FeedContent({
  data,
  memories,
  nextCursor = null,
  counts: initialCounts,
  query: baseQuery = {},
  stats,
  loading: loadingProp,
  initialKind = 'all',
  initialView,
  initialSelecting = false,
  title,
  onOpenMemory,
}: FeedScreenProps) {
  const nav = useNav({ onOpenMemory });
  const frame = useFrame();
  const { memories: loader, reportError } = useAppActions();
  const [kind, setKind] = useState<KindFilter>(initialKind);
  const [view, setView] = useState<ViewMode>(initialView ?? viewsFor(initialKind)[0]);
  const views = viewsFor(kind);
  // On a narrow screen the chip row scrolls: keep the selected type in view
  const chipsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = chipsRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !chip) return;
    const left = chip.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + chip.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: left - (row.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
    }
  }, [kind]);
  const pickKind = (k: KindFilter) => {
    setKind(k);
    // Each type opens in its own layout
    if (!viewsFor(k).includes(view) || viewsFor(k)[0] !== viewsFor(kind)[0]) setView(viewsFor(k)[0]);
  };
  const [selecting, setSelecting] = useState(initialSelecting);
  const [selected, setSelected] = useState<string[]>(initialSelecting ? [memories[0]?.id, memories[2]?.id].filter(Boolean) : []);

  const list = usePagedMemories({ memories, nextCursor, counts: initialCounts, baseQuery, kind });
  const { store, items: filtered, counts } = list;
  const card = useCardActions(list);
  const [statsState, setStats] = useState(stats);

  // A memory created anywhere (quick capture, the New memory dialog) lands at the top
  useMemoryCreated((m) => {
    const fits = Object.entries(baseQuery).every(([k, v]) => v === undefined || (m as unknown as Record<string, unknown>)[k] === v);
    if (!fits || store[m.id]) return;
    list.prepend(m);
    setStats((s) => s && { total: s.total + 1, thisWeek: s.thisWeek + 1 });
  });

  const quickSave = (d: CaptureDraft) => {
    if (!loader) return;
    const input = d.kind === 'link' ? { kind: 'link' as const, url: d.value, note: d.note } : { kind: 'note' as const, text: d.value, note: d.note };
    return loader.create(input).catch((e: unknown) => {
      reportError?.(e instanceof Error ? e.message : 'Could not save');
      throw e;
    });
  };
  const loading = loadingProp || list.loading;
  const isEmpty = !loading && (counts.all ?? 0) === 0 && list.allIds.length === 0;
  const firstName = data.user.name.split(' ')[0];
  const now = useClientNow();

  const toggleSelect = (m: Memory) =>
    setSelected((s) => (s.includes(m.id) ? s.filter((i) => i !== m.id) : [...s, m.id]));
  const clearSelection = () => {
    setSelected([]);
    setSelecting(false);
  };

  return (
    <Page wide>
      {/* Greeting */}
      {!title && (
        <div className="mb-5 flex items-end justify-between gap-4 lg:mb-7">
          <div>
            {/* The browser's day and hour, not the server's: hidden for the moment until hydrated */}
            <p className={cn('text-[13px] font-medium text-ink-3', !now && 'invisible')}>
              {now ? todayLabel.format(now) : ' '}
            </p>
            <h1
              className={cn(
                'mt-1 font-display text-[28px] font-semibold leading-tight tracking-tight text-ink sm:text-[34px]',
                !now && 'invisible'
              )}
            >
              {now ? greeting(now) : 'Hello'}, {firstName}
            </h1>
          </div>
          {statsState && !isEmpty && (
            <div className="hidden gap-6 text-right sm:flex">
              <div>
                <div className="font-display text-2xl font-semibold tabular-nums text-ink">{statsState.total}</div>
                <div className="text-xs text-ink-3">{plural(statsState.total, 'memory', 'memories', 'memories')}</div>
              </div>
              <div>
                <div className="font-display text-2xl font-semibold tabular-nums text-accent">+{statsState.thisWeek}</div>
                <div className="text-xs text-ink-3">this week</div>
              </div>
            </div>
          )}
        </div>
      )}
      {title && (
        <h1 className="mb-5 hidden font-display text-[34px] font-semibold tracking-tight text-ink lg:block">{title}</h1>
      )}

      {!title && (
        <div className="mb-6 max-w-3xl">
          <QuickCapture onSubmit={quickSave} onOpenFull={() => frame.openCapture('note')} onAttach={(k, files) => frame.openCapture(k, files)} />
        </div>
      )}

      {isEmpty ? (
        <EmptyState
          icon={<Inbox />}
          title="Your memories will live here"
          description="Save links, photos, documents and thoughts. AI makes sense of every memory, and search finds it by meaning — even when you forget the words."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button icon={<Plus className="size-4" />} onClick={() => frame.openCapture('note')}>
                First memory
              </Button>
              <Button variant="outline" onClick={() => frame.navigate('settings')}>
                Connect Telegram
              </Button>
            </div>
          }
        />
      ) : (
        <>
          {/* Filter bar */}
          <div className="sticky top-14 z-20 -mx-4 mb-4 flex items-center gap-2 bg-canvas/90 px-4 py-2 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
            <div ref={chipsRef} className="-my-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1 scrollbar-none">
              <Chip selected={kind === 'all'} onClick={() => pickKind('all')} count={counts.all ?? 0}>
                All
              </Chip>
              {!title && (
                <Chip selected={kind === 'favorites'} onClick={() => pickKind('favorites')} icon={<Star />}>
                  Favorites
                </Chip>
              )}
              {kindOrder
                .filter((k) => counts[k])
                .map((k) => {
                  const Icon = kindMeta[k].icon;
                  return (
                    <Chip key={k} selected={kind === k} onClick={() => pickKind(k)} icon={<Icon />} count={counts[k]}>
                      {kindMeta[k].plural}
                    </Chip>
                  );
                })}
            </div>
            <ViewSwitcher views={views} value={view} onChange={setView} />
            <IconButton
              label="Select multiple"
              size="sm"
              variant="outline"
              active={selecting}
              onClick={() => {
                setSelecting((s) => !s);
                setSelected([]);
              }}
            >
              <CheckSquare />
            </IconButton>
          </div>

          {loading ? (
            <div className="columns-2 gap-4 md:columns-3 xl:columns-4 [&>*]:mb-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <MemoryCardSkeleton key={i} tall={i % 3 === 0} />
              ))}
            </div>
          ) : (
            <MemoryCollection
              view={view}
              items={filtered}
              query={{ ...baseQuery, ...filterQuery(kind) }}
              collections={data.collections}
              selectable={selecting}
              selectedIds={selected}
              onSelect={toggleSelect}
              onOpen={(m) => nav.openMemory(m.id)}
              onToggleFavorite={card.toggleFavorite}
              onToggleTodo={card.toggleTodo}
              onRetry={card.retry}
            />
          )}

          {/* In stories (no loader) the button is a static mock */}
          {!loading && filtered.length > 0 && list.hasMore && (
            <div className="mt-10 flex justify-center">
              <Button variant="outline" onClick={list.loadMore} disabled={list.fetching}>
                {list.fetching ? 'Loading…' : 'Show more'}
              </Button>
            </div>
          )}
        </>
      )}

      <MemorySelection list={list} selected={selected} onClear={clearSelection} collections={data.collections} />
    </Page>
  );
}
