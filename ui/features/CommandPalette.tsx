'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Camera,
  CornerDownLeft,
  Globe,
  NotebookPen,
  Search,
  Settings,
  Sparkles,
  Star,
  FolderHeart,
  ListTodo,
  ShoppingBag,
} from 'lucide-react';
import type { Collection, Memory } from '../types';
import { cn } from '../lib/cn';
import { useResetOn } from '../lib/hooks';
import { Kbd } from '../primitives/Display';
import { KindIcon } from '../memory/kind';
import { formatRelative } from '../lib/format';
import { useAppActions } from '../layout/AppActions';

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: ReactNode;
}

/**
 * Memories matching the typed words, as you type (a short pause first).
 * The last results stay while the next ones load; null — no search actions (Storybook) or nothing typed.
 */
function useQuickSearch(open: boolean, query: string): Memory[] | null {
  const { search } = useAppActions();
  const q = query.trim();
  const [found, setFound] = useState<Memory[] | null>(null);
  useEffect(() => {
    if (!open || !search || !q) return;
    let stale = false;
    const timer = setTimeout(() => {
      search
        // By words: instant, and prefixes match while the word is still being typed
        .run({ q, limit: 6, mode: 'words' })
        .then((r) => !stale && setFound(r.items))
        .catch(() => undefined);
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, search, q]);
  return search && q ? (found ?? []) : null;
}

/** ⌘K: search memories + quick actions + navigation */
export function CommandPalette({
  open,
  onClose,
  recent,
  collections,
  initialQuery = '',
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  recent: Memory[];
  collections: Collection[];
  initialQuery?: string;
  /** `query` — what is typed (for "Search …" and "Ask …") */
  onSelect?: (id: string, query: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [index, setIndex] = useState(0);
  const found = useQuickSearch(open, query);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    // Typed words: memories from the server (Storybook: recent ones by title)
    const memories = !q ? recent : found ?? recent.filter((m) => m.title.toLowerCase().includes(q));
    const all: Item[] = [
      ...(q
        ? [
            {
              id: 'search',
              group: 'Search',
              label: `Search “${query.trim()}”`,
              hint: 'all memories',
              icon: <Search />,
            },
            {
              id: 'ask',
              group: 'Search',
              label: `Ask your memory: “${query.trim()}”`,
              hint: 'AI answer',
              icon: <Sparkles />,
            },
          ]
        : []),
      { id: 'new-note', group: 'Actions', label: 'New note', hint: 'N', icon: <NotebookPen /> },
      { id: 'new-link', group: 'Actions', label: 'Save a link', hint: 'L', icon: <Globe /> },
      { id: 'new-photo', group: 'Actions', label: 'Upload a photo', icon: <Camera /> },
      { id: 'new-product', group: 'Actions', label: 'Save a product to buy', icon: <ShoppingBag /> },
      ...memories
        .slice(0, 6)
        .map((m) => ({
          id: m.id,
          group: q ? 'Memories' : 'Recent',
          label: m.title || 'Untitled',
          hint: formatRelative(m.createdAt),
          icon: <KindIcon kind={m.kind} size="sm" />,
        })),
      ...collections
        .filter((c) => !q || c.name.toLowerCase().includes(q))
        .map((c) => ({
          id: c.id,
          group: 'Collections',
          label: c.name,
          hint: String(c.count),
          icon: <span className="text-base">{c.emoji}</span>,
        })),
      { id: 'todo', group: 'Go to', label: 'To-do & calendar', icon: <ListTodo /> },
      { id: 'favorites', group: 'Go to', label: 'Favorites', icon: <Star /> },
      { id: 'collections', group: 'Go to', label: 'All collections', icon: <FolderHeart /> },
      { id: 'settings', group: 'Go to', label: 'Settings', icon: <Settings /> },
    ];
    return q ? all.filter((i) => i.group === 'Search' || i.label.toLowerCase().includes(q) || i.group !== 'Actions') : all;
  }, [query, recent, collections, found]);

  useResetOn(query, () => setIndex(0));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setIndex((i) => Math.min(i + 1, items.length - 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setIndex((i) => Math.max(i - 1, 0));
      }
      if (e.key === 'Enter' && items[index]) onSelect?.(items[index].id, query.trim());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items, index, onClose, onSelect, query]);

  if (!open || typeof document === 'undefined') return null;

  let lastGroup = '';
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[8vh] sm:p-6 sm:pt-[12vh]">
      <div className="absolute inset-0 animate-fade-in bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative w-full max-w-2xl animate-scale-in overflow-hidden rounded-3xl border border-line bg-surface shadow-pop"
      >
        <div className="flex items-center gap-3 border-b border-line px-5">
          <Search className="size-5 text-ink-3" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a memory, collection, or action…"
            aria-label="Find a memory, collection, or action"
            className="h-14 flex-1 bg-transparent text-base text-ink placeholder:text-ink-3 focus:outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <div key={item.id + i}>
                {header && (
                  <div className="px-3 pb-1.5 pt-3 text-2xs font-semibold uppercase tracking-wider text-ink-3">{header}</div>
                )}
                <button
                  // Move, not enter: a list that changes under a resting pointer keeps the keyboard choice
                  onMouseMove={() => index !== i && setIndex(i)}
                  onClick={() => onSelect?.(item.id, query.trim())}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors [&_svg]:size-4',
                    i === index ? 'bg-surface-2 text-ink' : 'text-ink-2'
                  )}
                >
                  <span className={cn('flex size-6 items-center justify-center', item.group === 'Search' ? 'text-accent' : 'text-ink-3')}>
                    {item.icon}
                  </span>
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="text-xs text-ink-3">{item.hint}</span>}
                  {i === index && <ArrowRight className="text-ink-3" />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="hidden items-center gap-4 border-t border-line px-5 py-2.5 text-xs text-ink-3 sm:flex">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> navigate
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>
              <CornerDownLeft className="size-3" />
            </Kbd>
            open
          </span>
          <span className="ml-auto">Words from titles, text, notes and tags</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
