'use client';

import { useState } from 'react';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { Collection } from '../types';
import { cn } from '../lib/cn';
import { formatRelative, plural } from '../lib/format';
import { useResetOn } from '../lib/hooks';
import { useAppActions } from '../layout/AppActions';
import { Button, IconButton } from '../primitives/Button';
import { Input, Label, Textarea } from '../primitives/Field';
import { Dialog, Menu, MenuItem, MenuSeparator } from '../primitives/Overlay';
import { EmojiPicker } from './EmojiPicker';

/** Cover mosaic: 0 → gradient with emoji, 1 → full, 2 → split, 3 → big + 2, 4 → 2×2 */
export function CoverMosaic({ covers, emoji }: { covers: string[]; emoji: string }) {
  const c = covers.slice(0, 4);
  const img = (src: string, cls = '') => (
    <img
      key={src}
      src={src}
      alt=""
      loading="lazy"
      className={cn('size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]', cls)}
    />
  );
  if (c.length === 0)
    return (
      <div className="flex size-full items-center justify-center bg-gradient-to-br from-accent-soft via-surface-2 to-kind-image-soft">
        <span className="text-5xl opacity-90 transition-transform duration-500 group-hover:scale-110">{emoji}</span>
      </div>
    );
  if (c.length === 1) return <div className="size-full overflow-hidden">{img(c[0])}</div>;
  if (c.length === 2)
    return (
      <div className="grid size-full grid-cols-2 gap-0.5">
        {c.map((s) => (
          <div key={s} className="overflow-hidden">
            {img(s)}
          </div>
        ))}
      </div>
    );
  if (c.length === 3)
    return (
      <div className="grid size-full grid-cols-3 grid-rows-2 gap-0.5">
        <div className="col-span-2 row-span-2 overflow-hidden">{img(c[0])}</div>
        <div className="overflow-hidden">{img(c[1])}</div>
        <div className="overflow-hidden">{img(c[2])}</div>
      </div>
    );
  return (
    <div className="grid size-full grid-cols-2 grid-rows-2 gap-0.5">
      {c.map((s) => (
        <div key={s} className="overflow-hidden">
          {img(s)}
        </div>
      ))}
    </div>
  );
}

export function CollectionCard({
  collection,
  onOpen,
  onEdit,
  onDelete,
  menu = true,
}: {
  collection: Collection;
  onOpen?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  menu?: boolean;
}) {
  return (
    <article
      onClick={onOpen}
      aria-label={collection.name}
      className="group relative cursor-pointer rounded-2xl border border-line bg-surface shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-t-2xl bg-surface-2">
        <CoverMosaic covers={collection.covers} emoji={collection.emoji} />
      </div>
      <div className="relative px-3.5 pb-3.5 pt-6">
        <span className="absolute -top-6 left-3.5 flex size-11 items-center justify-center rounded-xl border-[3px] border-surface bg-surface-2 text-2xl shadow-card">
          {collection.emoji}
        </span>
        {menu && (
          <div className="absolute right-2 top-1.5" onClick={(e) => e.stopPropagation()}>
            <Menu
              trigger={({ toggle, open }) => (
                <IconButton
                  label="Actions"
                  size="sm"
                  onClick={toggle}
                  className={cn('opacity-0 transition-opacity group-hover:opacity-100 max-lg:opacity-100', open && 'opacity-100')}
                >
                  <MoreHorizontal />
                </IconButton>
              )}
            >
              <MenuItem icon={<Pencil />} onClick={onEdit}>
                Rename
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon={<Trash2 />} danger onClick={onDelete}>
                Delete
              </MenuItem>
            </Menu>
          </div>
        )}
        <h3 className="truncate pr-6 font-display text-[17px] font-semibold leading-snug text-ink">{collection.name}</h3>
        <p className={cn('mt-0.5 truncate text-[13px]', collection.description ? 'text-ink-2' : 'text-ink-3')}>
          {collection.description || 'No description'}
        </p>
        <p className="mt-2 truncate text-xs text-ink-3">
          {collection.count} {plural(collection.count, 'memory', 'memories', 'memories')}
          <span className="max-sm:hidden"> · updated {formatRelative(collection.updatedAt).toLowerCase()}</span>
        </p>
      </div>
    </article>
  );
}

/**
 * New collection, or edit one (`collection` given). Saves through the app's collection actions;
 * in Storybook (no actions) it hands back a local collection.
 */
export function CollectionDialog({
  open,
  onClose,
  collection,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  collection?: Collection;
  onSaved?: (c: Collection) => void;
}) {
  const { collections: actions } = useAppActions();
  const [emoji, setEmoji] = useState('✨');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each opening starts from the collection being edited (or a blank one)
  useResetOn(open ? (collection ?? 'new') : null, () => {
    if (!open) return;
    setEmoji(collection?.emoji ?? '✨');
    setName(collection?.name ?? '');
    setDescription(collection?.description ?? '');
    setError(null);
    setSaving(false);
  });

  const save = async () => {
    const input = { name: name.trim(), emoji, description: description.trim() || null };
    if (!input.name) return;
    if (!actions) {
      onSaved?.({ id: collection?.id ?? `local-${Date.now()}`, count: 0, covers: [], ...collection, ...input, description: input.description ?? undefined, updatedAt: new Date().toISOString() });
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = collection ? await actions.update(collection.id, input) : await actions.create(input);
      onSaved?.(saved);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={collection ? 'Edit collection' : 'New collection'}
      description={collection ? undefined : 'Gather related memories in one place'}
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
          <Button disabled={!name.trim() || saving} onClick={save}>
            {collection ? 'Save' : 'Create'}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 sm:grid-cols-[1fr_200px]">
        <div className="space-y-4">
          <div>
            <Label>Name</Label>
            <div className="flex items-center gap-2">
              <EmojiPicker value={emoji} onChange={setEmoji} />
              <div className="flex-1">
                <Input
                  autoFocus
                  aria-label="Collection name"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && save()}
                  placeholder="e.g. “Trip to Japan”"
                />
              </div>
            </div>
          </div>
          <div>
            <Label hint="optional">Description</Label>
            <Textarea
              aria-label="Description"
              value={description}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What’s this collection about? AI will take it into account when answering questions"
              className="min-h-[88px]"
            />
          </div>
        </div>
        <div className="hidden sm:block">
          <Label>Preview</Label>
          <CollectionCard
            menu={false}
            collection={{
              id: 'preview',
              name: name || 'Name',
              emoji,
              description: description || undefined,
              count: collection?.count ?? 0,
              covers: collection?.covers ?? [],
              updatedAt: new Date().toISOString(),
            }}
          />
        </div>
      </div>
    </Dialog>
  );
}

/** "Delete the collection?" — memories stay in the archive */
export function DeleteCollectionDialog({
  collection,
  onClose,
  onDeleted,
}: {
  collection: Collection | null;
  onClose: () => void;
  onDeleted?: (c: Collection) => void;
}) {
  const { collections: actions, reportError } = useAppActions();
  const [busy, setBusy] = useState(false);
  useResetOn(collection, () => setBusy(false));
  return (
    <Dialog
      open={!!collection}
      onClose={onClose}
      size="sm"
      title={`Delete “${collection?.name ?? ''}”?`}
      description="Its memories stay in your archive — only the collection goes."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            icon={<Trash2 className="size-4" />}
            disabled={busy}
            className="bg-danger text-white hover:bg-danger/90"
            onClick={async () => {
              if (!collection) return;
              setBusy(true);
              try {
                await actions?.remove(collection.id);
                onDeleted?.(collection);
                onClose();
              } catch (e) {
                reportError?.(e instanceof Error ? e.message : 'Could not delete');
                setBusy(false);
              }
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      {null}
    </Dialog>
  );
}
