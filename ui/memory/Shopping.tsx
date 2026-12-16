'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ShoppingBag, Store, Wallet } from 'lucide-react';
import type { Contact, Memory, MemoryQuery, ShoppingSummary } from '../types';
import { cn } from '../lib/cn';
import { domain, formatPrice } from '../lib/format';
import { Avatar } from '../primitives/Display';
import { useAppData } from '../layout/AppFrame';
import { useAppActions } from '../layout/AppActions';
import { AvatarStack, contactsByIds } from '../features/Contacts';
import { DueBadge, TodoCheck } from './todo';

/** Store: the explicit name or the URL's domain */
export function storeName(m: Memory) {
  return m.product?.store ?? (m.url ? domain(m.url) : undefined);
}

export function isBought(m: Memory) {
  return !!m.todo?.done;
}

/** Product card: picture on white, price, store, recipient, "Bought" checkbox */
export function ProductCard({
  memory,
  contacts = [],
  bought,
  onToggle,
  onOpen,
}: {
  memory: Memory;
  contacts?: Contact[];
  bought: boolean;
  onToggle?: () => void;
  onOpen?: () => void;
}) {
  const p = memory.product;
  const people = contactsByIds(contacts, memory.forContactIds);
  return (
    <article
      onClick={onOpen}
      className={cn(
        'group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift',
        bought && 'opacity-60 hover:opacity-100'
      )}
    >
      <div className="relative aspect-square overflow-hidden bg-white">
        {memory.image ? (
          <img
            src={memory.image}
            alt=""
            loading="lazy"
            className={cn('size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]', bought && 'grayscale')}
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-kind-shop-soft text-kind-shop">
            <ShoppingBag className="size-10" />
          </div>
        )}
        {p?.price !== undefined && (
          <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-surface/95 px-2 py-1 text-sm font-semibold tabular-nums text-ink shadow-card backdrop-blur">
            {formatPrice(p.price, p.currency)}
          </span>
        )}
        {people.length > 0 && (
          <span className="absolute right-2.5 top-2.5">
            <AvatarStack people={people} size={26} />
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-3">
        {storeName(memory) && (
          <div className="mb-1 flex items-center gap-1.5 text-xs text-ink-3">
            {memory.url ? (
              <img src={`https://www.google.com/s2/favicons?domain=${domain(memory.url)}&sz=32`} alt="" className="size-3.5 rounded-sm" />
            ) : (
              <Store className="size-3.5" />
            )}
            <span className="truncate">{storeName(memory)}</span>
          </div>
        )}
        <h3 className={cn('line-clamp-2 text-sm font-semibold leading-snug text-ink', bought && 'line-through decoration-ink-3/60')}>
          {memory.title}
        </h3>
        <div className="mt-auto flex items-center gap-2 pt-3">
          <TodoCheck verb="buy" done={bought} onToggle={onToggle} size="sm" />
          <span className={cn('text-xs font-medium', bought ? 'text-success' : 'text-ink-2')}>{bought ? 'Bought' : 'To buy'}</span>
          {memory.todo?.due && !bought && <DueBadge due={memory.todo.due} className="ml-auto" />}
        </div>
      </div>
    </article>
  );
}

/** Price × quantity of a product, if it has a price */
function amountOf(m: Memory): [string, number] | null {
  if (m.product?.price === undefined) return null;
  return [m.product.currency ?? 'USD', m.product.price * (m.product.quantity ?? 1)];
}

/** Counted from the products at hand — stories, or before the server answers */
function localSummary(items: Memory[], bought: (m: Memory) => boolean): ShoppingSummary {
  const totals: Record<string, number> = {};
  const people = new Map<string, number>();
  for (const m of items) {
    if (bought(m)) continue;
    const a = amountOf(m);
    if (a) totals[a[0]] = (totals[a[0]] ?? 0) + a[1];
    for (const id of m.forContactIds ?? []) people.set(id, (people.get(id) ?? 0) + 1);
  }
  return {
    toBuy: items.filter((m) => !bought(m)).length,
    bought: items.filter(bought).length,
    totals,
    recipients: [...people].map(([contactId, toBuy]) => ({ contactId, toBuy })),
  };
}

/**
 * The server's summary for a list (all its products, not just the loaded page) for one person or everyone.
 * Checkboxes ticked since it came adjust it right away: each loaded product remembers whether it was
 * bought when the summary was taken.
 */
function useShoppingSummary(query: MemoryQuery | undefined, person: string | null, items: Memory[], bought: (m: Memory) => boolean) {
  const { memories: loader } = useAppActions();
  const [server, setServer] = useState<{ key: string; summary: ShoppingSummary; baseline: Map<string, boolean> } | null>(null);
  // The query comes as a new object on every render: its content is the dependency
  const key = query ? JSON.stringify({ ...query, contactId: person ?? undefined }) : '';

  useEffect(() => {
    if (!loader || !key) return;
    let cancelled = false;
    loader
      .shopping(JSON.parse(key) as MemoryQuery)
      .then((summary) => {
        if (!cancelled) setServer({ key, summary, baseline: new Map() });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [loader, key]);

  const counted = items.filter((m) => !person || m.forContactIds?.includes(person));
  if (!server || server.key !== key) return localSummary(counted, bought);

  // Products seen for the first time (a new page) remember their state as of now
  let baseline = server.baseline;
  const unseen = items.filter((m) => !baseline.has(m.id));
  if (unseen.length) {
    baseline = new Map(baseline);
    for (const m of unseen) baseline.set(m.id, bought(m));
    setServer({ ...server, baseline });
  }

  const s = server.summary;
  const totals = { ...s.totals };
  const people = new Map(s.recipients.map((r) => [r.contactId, r.toBuy]));
  let toBuy = s.toBuy;
  for (const m of items) {
    const now = bought(m);
    const was = baseline.get(m.id)!;
    if (was === now) continue;
    const sign = now ? -1 : 1;
    for (const id of m.forContactIds ?? []) people.set(id, Math.max(0, (people.get(id) ?? 0) + sign));
    if (person && !m.forContactIds?.includes(person)) continue;
    toBuy += sign;
    const a = amountOf(m);
    if (a) totals[a[0]] = Math.max(0, (totals[a[0]] ?? 0) + sign * a[1]);
  }
  for (const cur of Object.keys(totals)) if (totals[cur] < 0.005) delete totals[cur];
  return {
    toBuy,
    bought: s.bought + (s.toBuy - toBuy),
    totals,
    recipients: [...people].filter(([, n]) => n > 0).map(([contactId, n]) => ({ contactId, toBuy: n })),
  };
}

/**
 * Shopping view: a summary with "left to spend" (from the server — every product of the list),
 * a recipient filter, "To buy" on top and "Bought" folded below. "Bought" is a done to-do
 * with the verb buy; checking off a product without a to-do creates one.
 */
export function ShoppingBoard({
  items,
  contacts: contactsProp,
  query,
  onOpen,
  onToggleTodo,
}: {
  items: Memory[];
  contacts?: Contact[];
  /** The list's filters — the summary covers all of its products */
  query?: MemoryQuery;
  onOpen?: (m: Memory) => void;
  /** Saves the change (and updates the list); without it the board keeps it to itself */
  onToggleTodo?: (m: Memory) => void;
}) {
  const app = useAppData();
  const contacts = useMemo(() => contactsProp ?? app?.contacts ?? [], [contactsProp, app?.contacts]);
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const [person, setPerson] = useState<string | null>(null);
  const [showBought, setShowBought] = useState(false);
  const bought = (m: Memory) => local[m.id] ?? isBought(m);

  const summary = useShoppingSummary(query, person, items, bought);
  // Everyone with something to buy (the server counts them over the whole list); the picked one stays
  const recipients = useMemo(() => {
    const ids = new Set([...summary.recipients.map((r) => r.contactId), ...(person ? [person] : [])]);
    return contacts.filter((c) => ids.has(c.id));
  }, [summary.recipients, contacts, person]);

  const visible = items.filter((m) => !person || m.forContactIds?.includes(person));
  const toBuy = visible.filter((m) => !bought(m));
  const done = visible.filter(bought);
  const toggle = (m: Memory) => (onToggleTodo ? onToggleTodo(m) : setLocal((l) => ({ ...l, [m.id]: !bought(m) })));

  const grid = (list: Memory[]) => (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
      {list.map((m) => (
        <ProductCard
          key={m.id}
          memory={m}
          contacts={contacts}
          bought={bought(m)}
          onToggle={() => toggle(m)}
          onOpen={() => onOpen?.(m)}
        />
      ))}
    </div>
  );
  const totals = Object.entries(summary.totals);

  return (
    <div>
      {/* Summary */}
      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-card">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-kind-shop-soft text-kind-shop">
            <ShoppingBag className="size-5" />
          </span>
          <div>
            <div className="text-sm font-semibold text-ink">{summary.toBuy} to buy</div>
            <div className="text-xs text-ink-3">{summary.bought} bought</div>
          </div>
        </div>
        {totals.length > 0 && (
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
              <Wallet className="size-5" />
            </span>
            <div>
              <div className="text-sm font-semibold tabular-nums text-ink">
                ≈ {totals.map(([c, v]) => formatPrice(v, c)).join(' + ')}
              </div>
              <div className="text-xs text-ink-3">left to spend</div>
            </div>
          </div>
        )}
        {recipients.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
            <span className="mr-1 text-xs text-ink-3">For</span>
            <button
              onClick={() => setPerson(null)}
              className={cn(
                'h-8 rounded-full border px-3 text-[13px] font-medium transition-colors',
                !person ? 'border-ink bg-ink text-canvas' : 'border-line text-ink-2 hover:border-line-strong'
              )}
            >
              Anyone
            </button>
            {recipients.map((c) => (
              <button
                key={c.id}
                onClick={() => setPerson(person === c.id ? null : c.id)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-[13px] font-medium transition-colors',
                  person === c.id ? 'border-ink bg-ink text-canvas' : 'border-line text-ink-2 hover:border-line-strong'
                )}
              >
                <Avatar name={c.name} src={c.avatar} size={22} />
                {c.name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}
      </div>

      {toBuy.length > 0 ? grid(toBuy) : <p className="py-10 text-center text-sm text-ink-3">Everything is bought 🎉</p>}

      {done.length > 0 && (
        <section className="mt-8">
          <button
            onClick={() => setShowBought((s) => !s)}
            className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-2 hover:text-ink"
          >
            <ChevronDown className={cn('size-4 transition-transform', !showBought && '-rotate-90')} />
            Bought · {done.length}
          </button>
          {showBought && grid(done)}
        </section>
      )}
    </div>
  );
}
