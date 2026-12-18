'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { CalendarRange, FolderPlus, Hash, LayoutDashboard, LayoutGrid, List, Rows3, ShoppingBag, Trash2, X } from 'lucide-react';
import type { Collection, Memory, MemoryKind, MemoryQuery } from '../types';
import { dayGroupLabel, groupByDay } from '../lib/format';
import { MemoryCard, MemoryRow, showsSummary, type MemoryCardProps } from './MemoryCard';
import { PhotoMonths, PhotoWall, memoryImages } from './Gallery';
import { ShoppingBoard } from './Shopping';
import { Button, IconButton } from '../primitives/Button';
import { Segmented } from '../primitives/Display';
import { Menu, MenuItem } from '../primitives/Overlay';

/**
 * grid / list / timeline — for any memories;
 * wall (Pinterest) and months (gallery by month) — for photos;
 * shopping — a shopping list for products.
 */
export type ViewMode = 'grid' | 'list' | 'timeline' | 'wall' | 'months' | 'shopping';

export const viewMeta: Record<ViewMode, { label: string; icon: ReactNode }> = {
  grid: { label: 'Grid', icon: <LayoutGrid /> },
  list: { label: 'List', icon: <List /> },
  timeline: { label: 'Timeline by day', icon: <Rows3 /> },
  wall: { label: 'Photo wall', icon: <LayoutDashboard /> },
  months: { label: 'Gallery by month', icon: <CalendarRange /> },
  shopping: { label: 'Shopping list', icon: <ShoppingBag /> },
};

/** Views that make sense for a type filter; the first one is the default */
export function viewsFor(kind: MemoryKind | 'all' | 'favorites'): ViewMode[] {
  if (kind === 'image') return ['wall', 'months', 'grid'];
  if (kind === 'product') return ['shopping', 'grid', 'list'];
  return ['grid', 'list', 'timeline'];
}

/** Default for a set of memories: all photos → the wall, all products → the shopping list */
export function defaultViewFor(items: Memory[]): ViewMode {
  if (items.length && items.every((m) => m.kind === 'image')) return 'wall';
  if (items.length && items.every((m) => m.kind === 'product')) return 'shopping';
  return 'grid';
}

interface CollectionProps extends Omit<MemoryCardProps, 'memory' | 'selected'> {
  items: Memory[];
  view: ViewMode;
  collections?: Collection[];
  selectedIds?: string[];
  /** The list's filters (shopping: its summary covers every product, not just the loaded ones) */
  query?: MemoryQuery;
}

/** Column count from container width (not the window — the grid also lives in narrow panels) */
function useColumns(ref: RefObject<HTMLDivElement | null>) {
  const [cols, setCols] = useState(2);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width;
      setCols(w >= 1100 ? 4 : w >= 720 ? 3 : 2);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return cols;
}

/** Estimated card height — used to place each card into the shortest column */
function estimateHeight(m: Memory) {
  let h = 110;
  const imgs = memoryImages(m).length;
  if (m.kind === 'answer') h += 110;
  else if (imgs > 3) h += 260;
  else if (imgs > 1) h += 195;
  else if (m.image) h += m.kind === 'image' ? 260 / (m.imageAspect ?? 1) : m.kind === 'product' ? 260 : 160;
  if (m.kind === 'file') h += 70;
  // The whole AI summary: about 40 characters a line of 20px in a column
  if (showsSummary(m)) h += 6 + Math.ceil(m.summary!.trim().length / 40) * 20;
  else if (m.excerpt) h += m.kind === 'note' || m.kind === 'answer' ? 90 : 40;
  if (m.todo) h += 44;
  if (m.status !== 'ready') h += 36;
  return h;
}

/** Masonry grid: left-to-right order, cards of varying height with no gaps */
export function MemoryMasonry({ items, selectedIds = [], ...card }: Omit<CollectionProps, 'view'>) {
  const ref = useRef<HTMLDivElement>(null);
  const cols = useColumns(ref);
  const columns = useMemo(() => {
    const out: Memory[][] = Array.from({ length: cols }, () => []);
    const heights = new Array(cols).fill(0);
    for (const m of items) {
      const i = heights.indexOf(Math.min(...heights));
      out[i].push(m);
      heights[i] += estimateHeight(m);
    }
    return out;
  }, [items, cols]);

  return (
    <div ref={ref} className="flex items-start gap-3 sm:gap-4">
      {columns.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col gap-3 sm:gap-4">
          {col.map((m) => (
            <MemoryCard key={m.id} memory={m} selected={selectedIds.includes(m.id)} {...card} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function MemoryList({ items, selectedIds = [], ...row }: Omit<CollectionProps, 'view'>) {
  return (
    <div className="divide-y divide-line/60 rounded-2xl border border-line bg-surface p-1.5 shadow-card">
      {items.map((m) => (
        <MemoryRow key={m.id} memory={m} selected={selectedIds.includes(m.id)} {...row} />
      ))}
    </div>
  );
}

/** Timeline: groups by day with sticky headers */
export function MemoryTimeline({ items, selectedIds = [], ...card }: Omit<CollectionProps, 'view'>) {
  return (
    <div className="space-y-8">
      {groupByDay(items).map((group) => (
        <section key={group[0].createdAt} className="relative">
          <h3 className="sticky top-14 z-10 -mx-1 mb-3 flex items-center gap-3 bg-canvas/90 px-1 py-2 backdrop-blur lg:top-0">
            <span className="font-display text-lg font-semibold text-ink">{dayGroupLabel(group[0].createdAt)}</span>
            <span className="h-px flex-1 bg-line" />
            <span className="text-xs text-ink-3">{group.length}</span>
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
            {group.map((m) => (
              <MemoryCard key={m.id} memory={m} selected={selectedIds.includes(m.id)} {...card} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function MemoryCollection({ view, query, ...props }: CollectionProps) {
  if (view === 'list') return <MemoryList {...props} />;
  if (view === 'timeline') return <MemoryTimeline {...props} />;
  if (view === 'wall') return <PhotoWall {...props} />;
  if (view === 'months') return <PhotoMonths {...props} />;
  if (view === 'shopping')
    return (
      <ShoppingBoard items={props.items} contacts={props.contacts} query={query} onOpen={props.onOpen} onToggleTodo={props.onToggleTodo} />
    );
  return <MemoryMasonry {...props} />;
}

/** View switcher: segmented control on desktop, a menu on mobile */
export function ViewSwitcher({
  views,
  value,
  onChange,
}: {
  views: ViewMode[];
  value: ViewMode;
  onChange: (v: ViewMode) => void;
}) {
  return (
    <>
      <div className="hidden sm:block">
        <Segmented
          value={value}
          onChange={onChange}
          size="sm"
          options={views.map((v) => ({ value: v, icon: viewMeta[v].icon, title: viewMeta[v].label }))}
        />
      </div>
      <div className="sm:hidden">
        <Menu
          trigger={({ toggle }) => (
            <IconButton label="View" size="sm" variant="outline" onClick={toggle}>
              {viewMeta[value].icon}
            </IconButton>
          )}
        >
          {views.map((v) => (
            <MenuItem key={v} icon={viewMeta[v].icon} onClick={() => onChange(v)}>
              {viewMeta[v].label}
            </MenuItem>
          ))}
        </Menu>
      </div>
    </>
  );
}

/** Floating action bar for selected memories */
export function SelectionBar({
  count,
  onClear,
  onAddToCollection,
  onTag,
  onDelete,
  extra,
}: {
  count: number;
  onClear: () => void;
  onAddToCollection?: () => void;
  onTag?: () => void;
  onDelete?: () => void;
  extra?: ReactNode;
}) {
  if (!count) return null;
  return (
    <div className="fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-[264px]">
      <div className="flex animate-slide-up items-center gap-1 rounded-2xl bg-ink p-1.5 pl-2 text-canvas shadow-pop">
        <IconButton label="Clear selection" size="sm" onClick={onClear} className="text-canvas/70 hover:bg-white/10 hover:text-canvas">
          <X />
        </IconButton>
        <span className="mr-2 text-sm font-medium tabular-nums">{count} selected</span>
        <Button size="sm" variant="ghost" icon={<FolderPlus className="size-4" />} onClick={onAddToCollection} className="text-canvas hover:bg-white/10 hover:text-canvas">
          <span className="max-sm:hidden">Add to collection</span>
        </Button>
        <Button size="sm" variant="ghost" icon={<Hash className="size-4" />} onClick={onTag} className="text-canvas hover:bg-white/10 hover:text-canvas">
          <span className="max-sm:hidden">Tags</span>
        </Button>
        {extra}
        <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={onDelete} className="text-red-300 hover:bg-red-500/20 hover:text-red-200">
          <span className="max-sm:hidden">Delete</span>
        </Button>
      </div>
    </div>
  );
}
