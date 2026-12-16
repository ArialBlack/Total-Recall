'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Cloud, GitMerge, Hash, List, MoreHorizontal, Pencil, Search, Sparkles, Trash2, X } from 'lucide-react';
import type { Memory, TagStat, TagSuggestion, TagSuggestions } from '../types';
import { AppFrame, type AppData } from '../layout/AppFrame';
import { useAppActions, useNav } from '../layout/AppActions';
import { Page, PageHeader } from '../layout/AppShell';
import type { NavKey } from '../layout/AppShell';
import { Segmented, Tag, EmptyState } from '../primitives/Display';
import { Button, IconButton } from '../primitives/Button';
import { Input } from '../primitives/Field';
import { Dialog, Menu, MenuItem, MenuSeparator } from '../primitives/Overlay';
import { MemoryRow } from '../memory/MemoryCard';
import { cn } from '../lib/cn';
import { plural } from '../lib/format';
import { useResetOn } from '../lib/hooks';
import { normalizeTag } from '../lib/tags';

export interface TagsScreenProps {
  data: AppData;
  tags: TagStat[];
  /** Stories: memories to show for a tag (the app loads them) */
  memories?: Memory[];
  suggested?: TagSuggestions;
  initialTag?: string;
  initialView?: 'cloud' | 'list';
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
}

type TagAction = { kind: 'rename' | 'merge' | 'delete'; tag: string };

const key = (s: { memoryId: string; tag: string }) => `${s.memoryId}:${s.tag}`;

/** Memories with a tag: loaded page by page in the app, demo ones in stories */
function useTagMemories(tag: string | undefined, version: number, demo: Memory[]) {
  const { memories: loader, reportError } = useAppActions();
  // `version` is the reload it came from: an older one is shown while the next loads
  const [state, setState] = useState<{ tag: string; version: number; items: Memory[]; cursor: string | null } | null>(null);
  useEffect(() => {
    if (!tag || !loader) return;
    let cancelled = false;
    loader
      .list({ tag })
      .then((p) => !cancelled && setState({ tag, version, items: p.items, cursor: p.nextCursor }))
      .catch((e: unknown) => {
        if (cancelled) return;
        reportError?.(e instanceof Error ? e.message : 'Could not load');
        // Stop "loading": keep what there was, or nothing
        setState((s) => (s?.tag === tag ? { ...s, version } : { tag, version, items: [], cursor: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [tag, version, loader, reportError]);

  if (!tag) return { items: [], loading: false, more: undefined };
  if (!loader) {
    // Mock memories have their own tags — show matches, or the first few as a demo
    const exact = demo.filter((m) => m.tags.includes(tag));
    return { items: exact.length ? exact : demo.slice(0, 4), loading: false, more: undefined };
  }
  const current = state?.tag === tag ? state : null;
  return {
    items: current?.items ?? [],
    loading: !current || current.version !== version,
    more: current?.cursor
      ? async () => {
          const p = await loader.list({ tag }, current.cursor);
          setState((s) => (s?.tag === tag ? { ...s, items: [...s.items, ...p.items], cursor: p.nextCursor } : s));
        }
      : undefined,
  };
}

export function TagsScreen({
  data,
  tags,
  memories = [],
  suggested = { items: [], total: 0 },
  initialTag,
  initialView = 'cloud',
  onNavigate,
  onOpenMemory,
}: TagsScreenProps) {
  const nav = useNav({ onNavigate, onOpenMemory });
  const { tags: actions, reportError } = useAppActions();
  const [view, setView] = useState<'cloud' | 'list'>(initialView);
  const [query, setQuery] = useState('');
  const [picked, setActive] = useState<string | undefined>(initialTag);
  // A renamed tag shows up once the fresh list arrives; a deleted one just disappears
  const activeTag = tags.find((t) => t.name === picked);
  const active = activeTag?.name;
  const [decided, setDecided] = useState<Set<string>>(new Set());
  // "Accept all" / "Dismiss all" — the section goes away until the server says otherwise
  const [allDecided, setAllDecided] = useState<TagSuggestions | null>(null);
  const [action, setAction] = useState<TagAction | null>(null);
  const pending = allDecided === suggested ? [] : suggested.items.filter((s) => !decided.has(key(s)));
  // only decisions still listed by the server count: after a refresh they are already out of `total`
  const pendingTotal = allDecided === suggested ? 0 : suggested.total - (suggested.items.length - pending.length);
  // The count changes after a merge — load the list again then
  const tagged = useTagMemories(active, activeTag?.count ?? 0, memories);

  const max = Math.max(...tags.map((t) => t.count), 1);
  const list = useMemo(
    () => tags.filter((t) => t.name.includes(query.trim().toLowerCase())).sort((a, b) => b.count - a.count),
    [tags, query]
  );

  const review = (kind: 'accept' | 'dismiss', items: TagSuggestion[]) => {
    setDecided((d) => new Set([...d, ...items.map(key)]));
    actions?.review(kind, items.map(({ memoryId, tag }) => ({ memoryId, tag }))).catch((e: unknown) => {
      reportError?.(e instanceof Error ? e.message : 'Could not save');
      setDecided((d) => new Set([...d].filter((k) => !items.some((i) => key(i) === k))));
    });
  };
  const reviewAll = (kind: 'accept' | 'dismiss') => {
    setAllDecided(suggested);
    actions?.review(kind, 'all').catch((e: unknown) => {
      reportError?.(e instanceof Error ? e.message : 'Could not save');
      setAllDecided(null);
    });
  };

  const tagMenu = (name: string) => (
    <>
      <MenuItem icon={<Pencil />} onClick={() => setAction({ kind: 'rename', tag: name })}>
        Rename
      </MenuItem>
      <MenuItem icon={<GitMerge />} onClick={() => setAction({ kind: 'merge', tag: name })}>
        Merge into…
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<Trash2 />} danger onClick={() => setAction({ kind: 'delete', tag: name })}>
        Delete tag
      </MenuItem>
    </>
  );

  return (
    <AppFrame data={data} active="tags" mobileTitle="Tags" onNavigate={onNavigate} onOpenMemory={onOpenMemory}>
      <Page wide>
        <PageHeader
          title="Tags"
          subtitle={`${tags.length} ${plural(tags.length, 'tag', 'tags', 'tags')} · click a tag to see its memories`}
        />

        {pending.length > 0 && (
          <section aria-label="Suggested tags" className="mt-6 rounded-3xl border border-line bg-gradient-to-br from-accent-soft/70 to-surface p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-xl bg-surface text-accent shadow-card">
                <Sparkles className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">
                  AI suggested {pendingTotal} {plural(pendingTotal, 'tag', 'tags', 'tags')}
                </div>
                <div className="text-xs text-ink-3">Accept the ones that fit — they make search better</div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => reviewAll('dismiss')}>
                Dismiss all
              </Button>
              <Button size="sm" variant="outline" onClick={() => reviewAll('accept')}>
                Accept all
              </Button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {pending.map((s) => (
                <div key={key(s)} className="flex items-center gap-1 rounded-full border border-line bg-surface py-1 pl-3 pr-1 shadow-card">
                  <span className="text-[13px] font-medium text-ink">#{s.tag}</span>
                  <span className="ml-1 hidden max-w-[160px] truncate text-xs text-ink-3 sm:inline">· {s.memoryTitle}</span>
                  <IconButton label={`Accept #${s.tag}`} size="sm" className="ml-1 size-7 text-success" onClick={() => review('accept', [s])}>
                    <Check />
                  </IconButton>
                  <IconButton label={`Dismiss #${s.tag}`} size="sm" className="size-7" onClick={() => review('dismiss', [s])}>
                    <X />
                  </IconButton>
                </div>
              ))}
              {pendingTotal > pending.length && (
                <span className="self-center px-1 text-xs text-ink-3">and {pendingTotal - pending.length} more</span>
              )}
            </div>
          </section>
        )}

        {tags.length === 0 ? (
          <div className="mt-6">
            <EmptyState icon={<Hash />} title="No tags yet" description="Add tags on a memory or to a selection in the feed — AI will suggest them too." />
          </div>
        ) : (
          <>
            <div className="mt-6 flex items-center gap-2">
              <div className="max-w-sm flex-1">
                <Input icon={<Search />} placeholder="Find a tag" aria-label="Find a tag" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <Segmented
                value={view}
                onChange={setView}
                options={[
                  { value: 'cloud', icon: <Cloud />, title: 'Cloud' },
                  { value: 'list', icon: <List />, title: 'List' },
                ]}
              />
            </div>

            <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_400px]">
              <div>
                {list.length === 0 ? (
                  <EmptyState icon={<Hash />} title="No such tag" description="Try another word" />
                ) : view === 'cloud' ? (
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-3 rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-7">
                    {list.map((t) => {
                      const w = t.count / max;
                      return (
                        <button
                          key={t.name}
                          aria-pressed={active === t.name}
                          onClick={() => setActive(t.name === active ? undefined : t.name)}
                          style={{ fontSize: `${14 + w * 16}px` }}
                          className={cn(
                            'rounded-xl px-2.5 py-1 font-medium leading-tight transition-colors',
                            active === t.name ? 'bg-ink text-canvas' : w > 0.6 ? 'text-ink hover:bg-surface-2' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                          )}
                        >
                          <span className="opacity-40">#</span>
                          {t.name}
                          <sup className="ml-0.5 text-[10px] font-semibold opacity-50">{t.count}</sup>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="divide-y divide-line/70 rounded-3xl border border-line bg-surface p-1.5 shadow-card">
                    {list.map((t) => (
                      <div
                        key={t.name}
                        onClick={() => setActive(t.name)}
                        className={cn(
                          'group flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2',
                          active === t.name && 'bg-accent-soft hover:bg-accent-soft'
                        )}
                      >
                        <Hash className="size-4 text-ink-3" />
                        <span className="w-40 truncate text-sm font-medium text-ink">{t.name}</span>
                        <div className="hidden h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2 sm:block">
                          <div className="h-full rounded-full bg-accent/70" style={{ width: `${(t.count / max) * 100}%` }} />
                        </div>
                        <span className="ml-auto w-10 text-right text-sm tabular-nums text-ink-3 sm:ml-0">{t.count}</span>
                        <div onClick={(e) => e.stopPropagation()}>
                          <Menu
                            trigger={({ toggle }) => (
                              <IconButton label={`Actions for #${t.name}`} size="sm" onClick={toggle} className="opacity-0 group-hover:opacity-100 max-sm:opacity-100">
                                <MoreHorizontal />
                              </IconButton>
                            )}
                          >
                            {tagMenu(t.name)}
                          </Menu>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Memories with the selected tag */}
              <aside aria-label="Memories with the tag" className="lg:sticky lg:top-8 lg:h-fit">
                {active ? (
                  <div className="rounded-3xl border border-line bg-surface p-4 shadow-card">
                    <div className="mb-3 flex items-center gap-2">
                      <Tag variant="active">{active}</Tag>
                      <span className="text-sm text-ink-3">
                        {activeTag!.count} {plural(activeTag!.count, 'memory', 'memories', 'memories')}
                      </span>
                      <IconButton label="Close" size="sm" className="ml-auto" onClick={() => setActive(undefined)}>
                        <X />
                      </IconButton>
                    </div>
                    <div className="space-y-0.5">
                      {tagged.loading && <p className="py-6 text-center text-sm text-ink-3">Loading…</p>}
                      {tagged.items.map((m) => (
                        <MemoryRow key={m.id} memory={m} onOpen={() => nav.openMemory(m.id)} />
                      ))}
                      {tagged.more && (
                        <div className="flex justify-center pt-2">
                          <Button size="sm" variant="ghost" onClick={tagged.more}>
                            Show more
                          </Button>
                        </div>
                      )}
                    </div>
                    <div className="mt-3 flex gap-2 border-t border-line pt-3">
                      <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setAction({ kind: 'rename', tag: active })}>
                        Rename
                      </Button>
                      <Button size="sm" variant="ghost" icon={<GitMerge className="size-3.5" />} onClick={() => setAction({ kind: 'merge', tag: active })}>
                        Merge
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Trash2 className="size-3.5" />}
                        className="ml-auto text-danger hover:text-danger"
                        onClick={() => setAction({ kind: 'delete', tag: active })}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="hidden rounded-3xl border border-dashed border-line-strong p-8 text-center lg:block">
                    <Hash className="mx-auto size-6 text-ink-3" />
                    <p className="mt-3 text-sm text-ink-3">Pick a tag to see its memories</p>
                  </div>
                )}
              </aside>
            </div>
          </>
        )}

        <TagActionDialog action={action} tags={tags} onClose={() => setAction(null)} onDone={(next) => setActive(next)} />
      </Page>
    </AppFrame>
  );
}

/** Rename, merge into another tag, or delete — with the outcome spelled out before saving */
function TagActionDialog({
  action,
  tags,
  onClose,
  onDone,
}: {
  action: TagAction | null;
  tags: TagStat[];
  onClose: () => void;
  /** The tag to show afterwards (the new name; none after deleting) */
  onDone: (tag: string | undefined) => void;
}) {
  const { tags: actions } = useAppActions();
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useResetOn(action, () => {
    setValue(action?.kind === 'rename' ? action.tag : '');
    setQuery('');
    setBusy(false);
    setError(null);
  });

  if (!action) return null;
  const tag = action.tag;
  const count = tags.find((t) => t.name === tag)?.count ?? 0;
  const memories = `${count} ${plural(count, 'memory', 'memories', 'memories')}`;
  const target = action.kind === 'rename' ? normalizeTag(value) : action.kind === 'merge' ? value : '';
  const mergesInto = action.kind === 'rename' && target !== tag && tags.some((t) => t.name === target);
  const canSave = action.kind === 'delete' || (!!target && target !== tag);

  const run = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      if (action.kind === 'rename') await actions?.rename(tag, target);
      if (action.kind === 'merge') await actions?.merge(tag, target);
      if (action.kind === 'delete') await actions?.remove(tag);
      onDone(action.kind === 'delete' ? undefined : target);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      setBusy(false);
    }
  };

  const title = action.kind === 'rename' ? `Rename #${tag}` : action.kind === 'merge' ? `Merge #${tag} into…` : `Delete #${tag}?`;
  const others = tags.filter((t) => t.name !== tag && t.name.includes(query.trim().toLowerCase()));

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={title}
      description={
        action.kind === 'delete'
          ? `It comes off ${memories}. The memories stay.`
          : action.kind === 'merge'
            ? `Its ${memories} get the tag you pick, and #${tag} goes away.`
            : undefined
      }
      footer={
        <>
          {error && (
            <p role="alert" className="mr-auto line-clamp-2 text-sm text-danger">
              {error}
            </p>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={action.kind === 'delete' ? 'danger' : 'primary'}
            className={action.kind === 'delete' ? 'bg-danger text-white hover:bg-danger/90' : undefined}
            disabled={!canSave || busy}
            onClick={run}
          >
            {action.kind === 'delete' ? 'Delete' : action.kind === 'merge' ? 'Merge' : mergesInto ? 'Merge' : 'Rename'}
          </Button>
        </>
      }
    >
      {action.kind === 'rename' && (
        <>
          <Input
            autoFocus
            aria-label="New name"
            value={value}
            maxLength={60}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && run()}
          />
          <p className="mt-2 text-xs text-ink-3">
            {mergesInto
              ? `#${target} already exists — the two tags will be merged.`
              : target && target !== value.trim()
                ? `Will be saved as #${target}`
                : `Changes the tag on ${memories}.`}
          </p>
        </>
      )}
      {action.kind === 'merge' && (
        <>
          <Input icon={<Search />} placeholder="Find a tag" aria-label="Find a tag to merge into" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="mt-3 max-h-72 space-y-0.5 overflow-y-auto">
            {others.length === 0 && <p className="py-6 text-center text-sm text-ink-3">No other tags</p>}
            {others.map((t) => (
              <button
                key={t.name}
                aria-pressed={value === t.name}
                onClick={() => setValue(t.name)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors',
                  value === t.name ? 'bg-accent-soft text-ink' : 'hover:bg-surface-2'
                )}
              >
                <Hash className="size-4 text-ink-3" />
                <span className="flex-1 truncate font-medium">{t.name}</span>
                <span className="tabular-nums text-ink-3">{t.count}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {action.kind === 'delete' && null}
    </Dialog>
  );
}
