'use client';

import { useState } from 'react';
import { Check, Search, Smartphone, UserPlus, Users } from 'lucide-react';
import type { Contact } from '../types';
import { cn } from '../lib/cn';
import { useAppActions } from '../layout/AppActions';
import { Avatar } from '../primitives/Display';
import { Button } from '../primitives/Button';
import { Input } from '../primitives/Field';
import { Dialog } from '../primitives/Overlay';

export function contactsByIds(all: Contact[], ids: string[] = []) {
  return ids.map((id) => all.find((c) => c.id === id)).filter(Boolean) as Contact[];
}

const firstName = (c: Contact) => c.name.split(' ')[0];

/** Overlapping avatars: for cards and rows */
export function AvatarStack({ people, size = 20, max = 3 }: { people: Contact[]; size?: number; max?: number }) {
  if (!people.length) return null;
  const rest = people.length - max;
  return (
    <span className="flex items-center -space-x-1.5" title={people.map((p) => p.name).join(', ')}>
      {people.slice(0, max).map((p) => (
        <span key={p.id} className="rounded-full ring-2 ring-surface">
          <Avatar name={p.name} src={p.avatar} size={size} />
        </span>
      ))}
      {rest > 0 && (
        <span
          style={{ width: size, height: size }}
          className="flex items-center justify-center rounded-full bg-surface-3 text-[10px] font-semibold text-ink-2 ring-2 ring-surface"
        >
          +{rest}
        </span>
      )}
    </span>
  );
}

/** "For Lena" / "For Lena, Mom +1" — compact recipient label */
export function ForLabel({ people, className }: { people: Contact[]; className?: string }) {
  if (!people.length) return null;
  const names = people.slice(0, 2).map(firstName).join(', ');
  const rest = people.length - 2;
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-xs text-ink-2', className)}>
      <AvatarStack people={people} size={18} max={2} />
      <span className="truncate">
        for {names}
        {rest > 0 && ` +${rest}`}
      </span>
    </span>
  );
}

/** Contact chips with a remove button (memory page, capture form) */
export function ContactChips({
  people,
  onRemove,
  onAdd,
  addLabel = 'Add person',
}: {
  people: Contact[];
  onRemove?: (id: string) => void;
  onAdd?: () => void;
  addLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {people.map((p) => (
        <span key={p.id} className="group inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-2 py-1 pl-1 pr-2.5 text-[13px] font-medium text-ink">
          <Avatar name={p.name} src={p.avatar} size={24} />
          {firstName(p)}
          {onRemove && (
            <button
              aria-label={`Remove ${p.name}`}
              onClick={() => onRemove(p.id)}
              className="-mr-1 rounded-full px-1 text-ink-3 hover:text-danger"
            >
              ×
            </button>
          )}
        </span>
      ))}
      {onAdd && (
        <button
          onClick={onAdd}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 text-[13px] font-medium text-ink-3 transition-colors hover:border-accent hover:text-accent [&_svg]:size-3.5"
        >
          <UserPlus />
          {addLabel}
        </button>
      )}
    </div>
  );
}

/**
 * Pick recipients from the address book. In the mobile app the list syncs
 * from the phone contacts; on the web you can add a person by name.
 */
export function ContactPicker({
  open,
  onClose,
  contacts,
  initial = [],
  onDone,
  title = 'Who is it for?',
}: {
  open: boolean;
  onClose: () => void;
  contacts: Contact[];
  initial?: string[];
  onDone?: (ids: string[]) => void;
  title?: string;
}) {
  const { contacts: actions } = useAppActions();
  const [picked, setPicked] = useState<string[]>(initial);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Contacts added here show up before the app's data refreshes
  const [created, setCreated] = useState<Contact[]>([]);
  // Each opening starts from the current recipients
  const initialKey = initial.join(',');
  const [shown, setShown] = useState({ open, initialKey });
  if (shown.open !== open || shown.initialKey !== initialKey) {
    setShown({ open, initialKey });
    if (open) {
      setPicked(initialKey ? initialKey.split(',') : []);
      setQuery('');
      setError(null);
    }
  }

  const all = [...contacts, ...created.filter((c) => !contacts.some((x) => x.id === c.id))];
  const q = query.trim().toLowerCase();
  const list = all.filter((c) => !q || c.name.toLowerCase().includes(q) || c.relation?.toLowerCase().includes(q));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  /** "Add “Lena” as a new contact": created and picked */
  const add = async () => {
    const name = query.trim();
    if (!name || adding) return;
    setAdding(true);
    setError(null);
    try {
      const c = actions ? await actions.create({ name }) : { id: `local-${Date.now()}`, name, source: 'manual' as const };
      setCreated((x) => [...x, c]);
      setPicked((p) => [...p, c.id]);
      setQuery('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add');
    } finally {
      setAdding(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      description="The person will show up on the card and in the to-do list"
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
          >
            {picked.length ? `Done · ${picked.length}` : 'Done'}
          </Button>
        </>
      }
    >
      <Input
        icon={<Search />}
        placeholder="Name or relation"
        aria-label="Find a person"
        value={query}
        maxLength={100}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && q && !list.length && add()}
        autoFocus
      />
      <div className="mt-3 space-y-0.5">
        {list.map((c) => {
          const on = picked.includes(c.id);
          return (
            <button
              key={c.id}
              onClick={() => toggle(c.id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors',
                on ? 'bg-accent-soft' : 'hover:bg-surface-2'
              )}
            >
              <Avatar name={c.name} src={c.avatar} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{c.name}</span>
                <span className="flex items-center gap-1 text-xs text-ink-3">
                  {c.relation}
                  {c.source === 'phone' && (
                    <>
                      {c.relation && <span>·</span>}
                      <Smartphone className="size-3" />
                      phone
                    </>
                  )}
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
        {q && !list.some((c) => c.name.toLowerCase() === q) && (
          <button
            onClick={add}
            disabled={adding}
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm text-accent hover:bg-accent-soft disabled:opacity-60"
          >
            <span className="flex size-9 items-center justify-center rounded-full border border-dashed border-accent/50">
              <UserPlus className="size-4" />
            </span>
            Add “{query.trim()}” as a new contact
          </button>
        )}
        {!q && list.length === 0 && (
          <div className="flex flex-col items-center py-8 text-center text-sm text-ink-3">
            <Users className="mb-2 size-6" />
            No contacts yet
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <p className="mt-4 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-xs text-ink-3">
        <Smartphone className="size-4 shrink-0" />
        In the mobile app your phone contacts appear here automatically.
      </p>
    </Dialog>
  );
}
