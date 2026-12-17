'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckSquare, Download, FolderMinus, MoreHorizontal, Pencil, Plus, Search, Sparkles, Trash2, Inbox } from 'lucide-react';
import type { Collection, CollectionStats, Memory, MemoryKind } from '../types';
import { cn } from '../lib/cn';
import { plural } from '../lib/format';
import { AppFrame, type AppData } from '../layout/AppFrame';
import { useAppActions, useNav } from '../layout/AppActions';
import { Page, type NavKey } from '../layout/AppShell';
import { MemoryCollection, ViewSwitcher, defaultViewFor, viewsFor, type ViewMode } from '../memory/MemoryCollection';
import { MemoryCardSkeleton, MemoryRow } from '../memory/MemoryCard';
import { memoryImages } from '../memory/Gallery';
import { KindIcon, kindMeta, kindOrder } from '../memory/kind';
import { filterQuery, usePagedMemories } from '../memory/usePagedMemories';
import { MemorySelection, useCardActions } from '../memory/MemorySelection';
import { Button, IconButton } from '../primitives/Button';
import { Input } from '../primitives/Field';
import { Chip, EmptyState } from '../primitives/Display';
import { Dialog, Drawer, Menu, MenuItem, MenuSeparator } from '../primitives/Overlay';
import { EmojiPicker } from '../features/EmojiPicker';
import { ChatPanel } from '../features/ChatPanel';
import { DeleteCollectionDialog } from '../features/CollectionCard';

export interface CollectionScreenProps {
  data: AppData;
  collection: Collection;
  /** The first page (in the app) or all memories (stories) */
  memories: Memory[];
  nextCursor?: string | null;
  /** Counters over the whole collection (otherwise counted from `memories`) */
  stats?: CollectionStats;
  /** Memories outside the collection — for the “Add memories” dialog in stories (the app loads them) */
  otherMemories?: Memory[];
  initialView?: ViewMode;
  initialSelecting?: boolean;
  initialChatOpen?: boolean;
  initialEditing?: boolean;
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
  onBack?: () => void;
}

const kindForms: Record<MemoryKind, [string, string, string]> = {
  link: ['link', 'links', 'links'],
  note: ['note', 'notes', 'notes'],
  image: ['photo', 'photos', 'photos'],
  file: ['file', 'files', 'files'],
  product: ['product', 'products', 'products'],
  answer: ['AI answer', 'AI answers', 'AI answers'],
};

const monthYear = (d: Date) => new Intl.DateTimeFormat('en-US', { month: 'short' }).format(d);

/** “Jan — Dec 2026” / “Mar 2025 — Dec 2026” */
function dateRange(from?: string, to?: string) {
  if (!from || !to) return null;
  const a = new Date(from);
  const b = new Date(to);
  if (a.getFullYear() === b.getFullYear()) {
    return a.getMonth() === b.getMonth()
      ? `${monthYear(b)} ${b.getFullYear()}`
      : `${monthYear(a)} — ${monthYear(b)} ${b.getFullYear()}`;
  }
  return `${monthYear(a)} ${a.getFullYear()} — ${monthYear(b)} ${b.getFullYear()}`;
}

/** Stories pass every memory: count from them */
function localStats(memories: Memory[]): CollectionStats {
  const counts: CollectionStats['counts'] = { all: memories.length };
  for (const m of memories) counts[m.kind] = (counts[m.kind] ?? 0) + 1;
  const ts = memories.map((m) => +new Date(m.createdAt));
  return {
    counts,
    photos: memories.reduce((n, m) => n + (m.kind === 'image' ? Math.max(1, memoryImages(m).length) : 0), 0),
    from: ts.length ? new Date(Math.min(...ts)).toISOString() : undefined,
    to: ts.length ? new Date(Math.max(...ts)).toISOString() : undefined,
  };
}

export function CollectionScreen(props: CollectionScreenProps) {
  const nav = useNav(props);
  return (
    <AppFrame
      data={props.data}
      active="collection"
      activeCollectionId={props.collection.id}
      mobileTitle={props.collection.name}
      onBack={props.onBack ?? (() => nav.navigate('collections'))}
      onNavigate={props.onNavigate}
      onOpenMemory={props.onOpenMemory}
    >
      <CollectionContent {...props} />
    </AppFrame>
  );
}

function CollectionContent({
  collection,
  memories,
  nextCursor = null,
  stats: statsProp,
  otherMemories = [],
  initialView,
  initialSelecting = false,
  initialChatOpen = false,
  initialEditing = false,
  data,
  onOpenMemory,
  onNavigate,
}: CollectionScreenProps) {
  const nav = useNav({ onOpenMemory, onNavigate });
  const { collections: actions, reportError } = useAppActions();
  const [emoji, setEmoji] = useState(collection.emoji);
  const [name, setName] = useState(collection.name);
  const [description, setDescription] = useState(collection.description ?? '');
  const [editing, setEditing] = useState<'name' | 'description' | null>(initialEditing ? 'name' : null);
  const [deleting, setDeleting] = useState(false);

  const stats = useMemo(() => statsProp ?? localStats(memories), [statsProp, memories]);
  const [kind, setKind] = useState<MemoryKind | 'all'>('all');
  const list = usePagedMemories({
    memories,
    nextCursor,
    counts: statsProp?.counts,
    baseQuery: { collectionId: collection.id },
    kind,
  });
  const card = useCardActions(list);
  // Server counters, adjusted locally (removals); in stories — counted from `memories`
  const counts = list.counts;
  const total = counts.all ?? 0;
  const kinds = kindOrder.filter((k) => counts[k]);
  // A collection of only photos/products uses that type's layouts even under "All"
  const only = kinds.length === 1 && (kinds[0] === 'image' || kinds[0] === 'product') ? kinds[0] : null;
  const views = viewsFor(kind === 'all' && only ? only : kind);
  const [view, setView] = useState<ViewMode>(initialView ?? (only ? viewsFor(only)[0] : defaultViewFor(memories)));
  const pickKind = (k: MemoryKind | 'all') => {
    setKind(k);
    const next = viewsFor(k === 'all' && only ? only : k);
    if (!next.includes(view) || next[0] !== views[0]) setView(next[0]);
  };

  const [selecting, setSelecting] = useState(initialSelecting);
  const [selected, setSelected] = useState<string[]>(
    initialSelecting ? [memories[0]?.id, memories[1]?.id].filter(Boolean) : []
  );
  const clearSelection = () => {
    setSelected([]);
    setSelecting(false);
  };
  const [chat, setChat] = useState(initialChatOpen);
  const [adding, setAdding] = useState(false);

  /** Saves a header field; an empty name goes back to the saved one */
  const saveField = (patch: { name?: string; emoji?: string; description?: string | null }) => {
    if (patch.name !== undefined && !patch.name.trim()) {
      setName(collection.name);
      return;
    }
    actions?.update(collection.id, patch).catch((e: unknown) => reportError?.(e instanceof Error ? e.message : 'Could not save'));
  };
  const finishName = () => {
    setEditing(null);
    if (name.trim() !== collection.name) saveField({ name: name.trim() });
  };
  const finishDescription = () => {
    setEditing(null);
    if (description.trim() !== (collection.description ?? '')) saveField({ description: description.trim() || null });
  };

  const removeSelected = () => {
    const ids = selected;
    list.drop(ids);
    actions?.removeMemories(collection.id, ids).catch((e: unknown) => reportError?.(e instanceof Error ? e.message : 'Could not remove'));
    clearSelection();
  };

  const range = dateRange(stats.from, stats.to);

  return (
    <Page wide>
      {/* ===== Collection header ===== */}
      <header className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <EmojiTile
          value={emoji}
          onChange={(e) => {
            setEmoji(e);
            saveField({ emoji: e });
          }}
        />

        <div className="min-w-0 flex-1">
          {editing === 'name' ? (
            <input
              autoFocus
              aria-label="Collection name"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              onBlur={finishName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  setName(collection.name);
                  setEditing(null);
                }
              }}
              className="-mx-2 w-full rounded-xl bg-surface px-2 font-display text-[28px] font-semibold leading-tight tracking-tight text-ink ring-2 ring-accent/30 focus:outline-none sm:text-[34px]"
            />
          ) : (
            <h1
              onClick={() => setEditing('name')}
              title="Click to rename"
              className="-mx-2 cursor-text rounded-xl px-2 font-display text-[28px] font-semibold leading-tight tracking-tight text-ink transition-colors hover:bg-surface-2 sm:text-[34px]"
            >
              {name}
            </h1>
          )}

          {editing === 'description' ? (
            <textarea
              autoFocus
              aria-label="Collection description"
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={finishDescription}
              className="-mx-2 mt-1 w-full resize-none rounded-xl bg-surface px-2 py-1 text-[15px] leading-6 text-ink-2 ring-2 ring-accent/30 focus:outline-none"
            />
          ) : (
            <p
              onClick={() => setEditing('description')}
              className={cn(
                '-mx-2 mt-1 max-w-2xl cursor-text rounded-xl px-2 py-1 text-[15px] leading-6 transition-colors hover:bg-surface-2',
                description ? 'text-ink-2' : 'text-ink-3 italic'
              )}
            >
              {description || 'Add a description…'}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-ink-3">
            <span className="font-medium text-ink-2">
              {total} {plural(total, 'memory', 'memories', 'memories')}
            </span>
            {range && <span>{range}</span>}
            {kinds.length > 0 && (
              <span className="flex items-center">
                <span className="flex -space-x-1.5">
                  {kinds.map((k) => (
                    <KindIcon key={k} kind={k} size="sm" className="rounded-full ring-2 ring-canvas" />
                  ))}
                </span>
                <span className="ml-2">
                  {kinds
                    .map((k) => {
                      const n = k === 'image' ? stats.photos : counts[k] ?? 0;
                      return `${n} ${plural(n, ...kindForms[k])}`;
                    })
                    .join(' · ')}
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
          <Button icon={<Sparkles className="size-4" />} onClick={() => setChat(true)} className="max-sm:flex-1">
            Ask this collection
          </Button>
          <Button variant="outline" icon={<Plus className="size-4" />} onClick={() => setAdding(true)} aria-label="Add memories">
            <span className="max-sm:hidden lg:hidden">Add</span>
            <span className="max-lg:hidden">Add memories</span>
          </Button>
          <Menu
            trigger={({ toggle }) => (
              <IconButton label="More" variant="outline" onClick={toggle}>
                <MoreHorizontal />
              </IconButton>
            )}
          >
            <MenuItem icon={<Pencil />} onClick={() => setEditing('name')}>
              Rename
            </MenuItem>
            <MenuItem icon={<Download />} onClick={() => actions && window.location.assign(actions.exportUrl(collection.id))}>
              Export to Markdown
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<Trash2 />} danger onClick={() => setDeleting(true)}>
              Delete collection
            </MenuItem>
          </Menu>
        </div>
      </header>

      {total === 0 && list.allIds.length === 0 ? (
        <div className="mt-10 rounded-3xl border-2 border-dashed border-line-strong">
          <EmptyState
            icon={<Inbox />}
            title="This collection is empty"
            description="Add memories here or from the feed — then you can ask AI about the whole collection at once."
            action={
              <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
                Add memories
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {/* ===== Toolbar ===== */}
          <div className="sticky top-14 z-20 -mx-4 mb-4 mt-7 flex items-center gap-2 bg-canvas/90 px-4 py-2 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
            <div className="-my-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1 scrollbar-none">
              <Chip selected={kind === 'all'} onClick={() => pickKind('all')} count={total}>
                All
              </Chip>
              {kinds.length > 1 &&
                kinds.map((k) => {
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

          {list.loading ? (
            <div className="columns-2 gap-4 md:columns-3 xl:columns-4 [&>*]:mb-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <MemoryCardSkeleton key={i} tall={i % 3 === 0} />
              ))}
            </div>
          ) : (
            <MemoryCollection
              view={view}
              items={list.items}
              query={{ collectionId: collection.id, ...filterQuery(kind) }}
              collections={data.collections}
              selectable={selecting}
              selectedIds={selected}
              onSelect={(m) => setSelected((s) => (s.includes(m.id) ? s.filter((i) => i !== m.id) : [...s, m.id]))}
              onOpen={(m) => nav.openMemory(m.id)}
              onToggleFavorite={card.toggleFavorite}
              onToggleTodo={card.toggleTodo}
              onRetry={card.retry}
            />
          )}

          {!list.loading && list.items.length > 0 && list.hasMore && !!statsProp && (
            <div className="mt-10 flex justify-center">
              <Button variant="outline" onClick={list.loadMore} disabled={list.fetching}>
                {list.fetching ? 'Loading…' : 'Show more'}
              </Button>
            </div>
          )}
        </>
      )}

      <MemorySelection
        list={list}
        selected={selected}
        onClear={clearSelection}
        collections={data.collections.filter((c) => c.id !== collection.id)}
        extra={
          <Button
            size="sm"
            variant="ghost"
            icon={<FolderMinus className="size-4" />}
            onClick={removeSelected}
            className="text-canvas hover:bg-white/10 hover:text-canvas"
          >
            <span className="max-sm:hidden">Remove from collection</span>
          </Button>
        }
      />

      <AddMemoriesDialog
        open={adding}
        onClose={() => setAdding(false)}
        collectionId={collection.id}
        collectionName={name}
        demo={otherMemories}
      />
      <DeleteCollectionDialog
        collection={deleting ? collection : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => nav.navigate('collections')}
      />

      <Drawer open={chat} onClose={() => setChat(false)} width={460}>
        <ChatPanel
          title="Ask this collection"
          context={`${emoji} ${name} · ${total} ${plural(total, 'memory', 'memories', 'memories')}`}
          messages={[]}
          scope={{ scope: 'collection', collectionId: collection.id }}
          suggestions={['Build an itinerary', 'What do these have in common?', 'Make a checklist']}
          canSave
          onClose={() => setChat(false)}
          onOpenMemory={(id) => {
            setChat(false);
            nav.openMemory(id);
          }}
        />
      </Drawer>
    </Page>
  );
}

function EmojiTile({ value, onChange }: { value: string; onChange: (e: string) => void }) {
  return (
    <div className="relative w-fit [&>div>button]:size-16 [&>div>button]:rounded-2xl [&>div>button]:bg-gradient-to-br [&>div>button]:from-accent-soft [&>div>button]:to-kind-image-soft [&>div>button]:text-[32px] [&>div>button]:shadow-card sm:[&>div>button]:size-24 sm:[&>div>button]:rounded-3xl sm:[&>div>button]:text-5xl">
      <EmojiPicker value={value} onChange={onChange} />
    </div>
  );
}

/**
 * Pick memories that aren't in the collection yet. The app loads them page by page
 * (newest first) and filters the loaded ones by title; stories pass `demo`.
 */
function AddMemoriesDialog({
  open,
  onClose,
  collectionId,
  collectionName,
  demo,
}: {
  open: boolean;
  onClose: () => void;
  collectionId: string;
  collectionName: string;
  demo: Memory[];
}) {
  const { memories: loader, reportError } = useAppActions();
  const [items, setItems] = useState<Memory[]>(demo);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(open && !!loader);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // The caller shows the loading state
  const load = (from: string | null) => {
    if (!loader) return;
    loader
      .list({ notInCollectionId: collectionId }, from)
      .then(
        (page) => {
          setItems((x) => (from ? [...x, ...page.items] : page.items));
          setCursor(page.nextCursor);
        },
        (e) => reportError?.(e instanceof Error ? e.message : 'Could not load memories'),
      )
      .finally(() => setLoading(false));
  };
  // Each opening starts afresh
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setPicked([]);
      setQuery('');
      setSaving(false);
      setLoading(!!loader);
    }
  }
  useEffect(() => {
    if (open) load(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const add = async () => {
    if (!loader) return onClose();
    setSaving(true);
    try {
      await loader.addToCollections(picked, [collectionId]);
      onClose();
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Could not add');
      setSaving(false);
    }
  };

  const q = query.trim().toLowerCase();
  const list = items.filter((m) => !q || m.title.toLowerCase().includes(q));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add memories"
      description={`To “${collectionName}”`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!picked.length || saving} onClick={add}>
            {picked.length ? `Add ${picked.length}` : 'Add'}
          </Button>
        </>
      }
    >
      <Input icon={<Search />} placeholder="Find a memory" aria-label="Find a memory" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="mt-3 space-y-0.5">
        {!loading && list.length === 0 && <p className="py-10 text-center text-sm text-ink-3">{items.length ? 'Nothing found' : 'Every memory is already here'}</p>}
        {list.map((m) => (
          <MemoryRow
            key={m.id}
            memory={m}
            selectable
            selected={picked.includes(m.id)}
            onSelect={(x) => setPicked((p) => (p.includes(x.id) ? p.filter((i) => i !== x.id) : [...p, x.id]))}
          />
        ))}
        {cursor && (
          <div className="flex justify-center pt-2">
            <Button size="sm" variant="ghost" disabled={loading} onClick={() => (setLoading(true), load(cursor))}>
              {loading ? 'Loading…' : 'Show more'}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
