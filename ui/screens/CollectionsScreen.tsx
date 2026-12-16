'use client';

import { useEffect, useMemo, useState } from 'react';
import { FolderHeart, Plus, Search, Globe, Image as ImageIcon, FileText, Inbox } from 'lucide-react';
import type { Collection, SmartCollection, SmartCollectionId } from '../types';
import { cn } from '../lib/cn';
import { plural } from '../lib/format';
import { AppFrame, useFrame, type AppData } from '../layout/AppFrame';
import { useNav } from '../layout/AppActions';
import { Page, PageHeader, type NavKey } from '../layout/AppShell';
import { Button } from '../primitives/Button';
import { Input } from '../primitives/Field';
import { EmptyState, Segmented, SectionTitle } from '../primitives/Display';
import { CollectionCard, CollectionDialog, DeleteCollectionDialog } from '../features/CollectionCard';

type Sort = 'recent' | 'name' | 'size';

export interface CollectionsScreenProps {
  data: AppData;
  /** With covers (up to 4 pictures each) */
  collections: Collection[];
  smart?: SmartCollection[];
  initialCreateOpen?: boolean;
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
}

const smartLook: Record<SmartCollectionId, { icon: typeof Inbox; fg: string; bg: string }> = {
  unsorted: { icon: Inbox, fg: 'text-accent', bg: 'bg-accent-soft' },
  unread: { icon: Globe, fg: 'text-kind-link', bg: 'bg-kind-link-soft' },
  photos: { icon: ImageIcon, fg: 'text-kind-image', bg: 'bg-kind-image-soft' },
  documents: { icon: FileText, fg: 'text-kind-file', bg: 'bg-kind-file-soft' },
};

export function CollectionsScreen(props: CollectionsScreenProps) {
  return (
    <AppFrame
      data={props.data}
      active="collections"
      mobileTitle="Collections"
      onNavigate={props.onNavigate}
      onOpenMemory={props.onOpenMemory}
    >
      <CollectionsContent {...props} />
    </AppFrame>
  );
}

function CollectionsContent({ collections, smart = [], initialCreateOpen, onNavigate }: CollectionsScreenProps) {
  const nav = useNav({ onNavigate });
  const frame = useFrame();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [editing, setEditing] = useState<Collection | null>(null);
  const [deleting, setDeleting] = useState<Collection | null>(null);
  useEffect(() => {
    if (initialCreateOpen) frame.openNewCollection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCreateOpen]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = collections.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.description?.toLowerCase().includes(q)
    );
    return [...filtered].sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'en')
        : sort === 'size'
          ? b.count - a.count
          : +new Date(b.updatedAt) - +new Date(a.updatedAt)
    );
  }, [collections, query, sort]);

  const total = collections.reduce((s, c) => s + c.count, 0);

  return (
    <Page wide>
      <PageHeader
        title="Collections"
        subtitle={
          collections.length
            ? `${collections.length} ${plural(collections.length, 'collection', 'collections', 'collections')} · ${total} ${plural(total, 'memory', 'memories', 'memories')}`
            : undefined
        }
        actions={
          <Button icon={<Plus className="size-4" />} onClick={frame.openNewCollection}>
            <span className="max-sm:hidden">New collection</span>
            <span className="sm:hidden">Create</span>
          </Button>
        }
      />

      {smart.some((s) => s.count > 0) && (
        <section className="mt-7">
          <SectionTitle>Smart collections</SectionTitle>
          <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 scrollbar-none sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
            {smart.map((s) => {
              const look = smartLook[s.id];
              return (
                <button
                  key={s.id}
                  onClick={() => nav.navigate('smart', s.id)}
                  className="flex shrink-0 items-center gap-3 rounded-2xl border border-line bg-surface py-2.5 pl-2.5 pr-4 text-left shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift"
                >
                  <span className={cn('flex size-9 items-center justify-center rounded-xl [&_svg]:size-[18px]', look.bg, look.fg)}>
                    <look.icon />
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-ink">{s.title}</span>
                    <span className="text-xs tabular-nums text-ink-3">
                      {s.count} {plural(s.count, 'memory', 'memories', 'memories')}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {collections.length === 0 ? (
        <EmptyState
          icon={<FolderHeart />}
          title="No collections yet"
          description="Collections gather related memories: a trip, a project, recipes. You can ask AI about a whole collection at once."
          action={
            <Button icon={<Plus className="size-4" />} onClick={frame.openNewCollection}>
              Create your first
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-4 mt-8 flex flex-wrap items-center gap-3">
            <div className="min-w-[200px] max-w-sm flex-1">
              <Input icon={<Search />} placeholder="Find a collection" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <div className="ml-auto">
              <Segmented
                value={sort}
                onChange={setSort}
                size="sm"
                options={[
                  { value: 'recent', label: 'Recent' },
                  { value: 'name', label: 'Name' },
                  { value: 'size', label: 'Size' },
                ]}
              />
            </div>
          </div>

          {list.length === 0 ? (
            <p className="py-16 text-center text-sm text-ink-3">Nothing found for “{query}”</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 xl:grid-cols-4">
              {list.map((c) => (
                <CollectionCard
                  key={c.id}
                  collection={c}
                  onOpen={() => nav.navigate('collection', c.id)}
                  onEdit={() => setEditing(c)}
                  onDelete={() => setDeleting(c)}
                />
              ))}
              <button
                onClick={frame.openNewCollection}
                className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-line-strong text-ink-3 transition-colors hover:border-accent hover:bg-accent-soft/40 hover:text-accent"
              >
                <span className="flex size-12 items-center justify-center rounded-2xl bg-surface-2">
                  <Plus className="size-5" />
                </span>
                <span className="text-sm font-medium">New collection</span>
              </button>
            </div>
          )}
        </>
      )}

      <CollectionDialog open={!!editing} collection={editing ?? undefined} onClose={() => setEditing(null)} />
      <DeleteCollectionDialog collection={deleting} onClose={() => setDeleting(null)} />
    </Page>
  );
}
