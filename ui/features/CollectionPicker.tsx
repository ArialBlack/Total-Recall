'use client';

import { useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import type { Collection } from '../types';
import { cn } from '../lib/cn';
import { plural } from '../lib/format';
import { useResetOn } from '../lib/hooks';
import { Dialog } from '../primitives/Overlay';
import { Button } from '../primitives/Button';
import { Input } from '../primitives/Field';
import { useAppActions } from '../layout/AppActions';
import { EmojiPicker } from './EmojiPicker';

/** Add one or more memories to collections */
export function CollectionPicker({
  open,
  onClose,
  collections,
  initial = [],
  count = 1,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  collections: Collection[];
  initial?: string[];
  /** How many memories are being added */
  count?: number;
  /** The picked collection ids */
  onDone?: (ids: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>(initial);
  // Each opening starts from the current membership
  const initialKey = initial.join(',');
  useResetOn(open ? initialKey : null, () => {
    if (open) setPicked(initialKey ? initialKey.split(',') : []);
  });
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [emoji, setEmoji] = useState('✨');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Collections created here show up before the app's data refreshes
  const [created, setCreated] = useState<Collection[]>([]);
  const { collections: actions } = useAppActions();
  const all = [...collections, ...created.filter((c) => !collections.some((x) => x.id === c.id))];
  const list = all.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()));

  const create = async () => {
    const input = { name: name.trim(), emoji };
    if (!input.name) return;
    setError(null);
    try {
      const c = actions
        ? await actions.create(input)
        : { ...input, id: `local-${Date.now()}`, count: 0, covers: [], updatedAt: new Date().toISOString() };
      setCreated((x) => [...x, c]);
      setPicked((p) => [...p, c.id]);
      setCreating(false);
      setName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Add to collection"
      description={count > 1 ? `${count} ${plural(count, 'memory', 'memories', 'memories')}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onDone?.(picked);
              onClose();
            }}
            // A single memory may leave every collection; adding a selection needs at least one
            disabled={count > 1 && !picked.length}
          >
            Done
          </Button>
        </>
      }
    >
      <Input icon={<Search />} placeholder="Find a collection" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="mt-3 space-y-0.5">
        {list.map((c) => {
          const on = picked.includes(c.id);
          return (
            <button
              key={c.id}
              onClick={() => setPicked((p) => (on ? p.filter((x) => x !== c.id) : [...p, c.id]))}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors',
                on ? 'bg-accent-soft' : 'hover:bg-surface-2'
              )}
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-surface-2 text-xl">{c.emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{c.name}</span>
                <span className="text-xs text-ink-3">
                  {c.count} {plural(c.count, 'memory', 'memories', 'memories')}
                </span>
              </span>
              <span
                className={cn(
                  'flex size-5 items-center justify-center rounded-md border-2 [&_svg]:size-3',
                  on ? 'border-accent bg-accent text-accent-ink' : 'border-line-strong text-transparent'
                )}
              >
                <Check strokeWidth={3} />
              </span>
            </button>
          );
        })}
      </div>

      {creating ? (
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-line p-2">
          <EmojiPicker value={emoji} onChange={setEmoji} />
          <input
            autoFocus
            value={name}
            maxLength={80}
            aria-label="Collection name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
            placeholder="Collection name"
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-3 focus:outline-none"
          />
          <Button size="sm" disabled={!name.trim()} onClick={create}>
            Create
          </Button>
        </div>
      ) : (
        <button
          onClick={() => {
            setCreating(true);
            setName(query.trim());
          }}
          className="mt-2 flex w-full items-center gap-3 rounded-xl p-2 text-left text-sm font-medium text-accent transition-colors hover:bg-accent-soft"
        >
          <span className="flex size-10 items-center justify-center rounded-xl border-2 border-dashed border-accent/40">
            <Plus className="size-4" />
          </span>
          New collection
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}
