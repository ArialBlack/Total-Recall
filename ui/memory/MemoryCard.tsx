'use client';

import { useState, type ReactNode } from 'react';
import { AlertTriangle, BrainCircuit, Check, Globe, RotateCw, Sparkles, Star } from 'lucide-react';
import type { Collection, Contact, Memory } from '../types';
import { cn } from '../lib/cn';
import { domain, formatPrice, formatRelative } from '../lib/format';
import { useAppData } from '../layout/AppFrame';
import { AvatarStack, ForLabel, contactsByIds } from '../features/Contacts';
import { KindIcon, kindMeta } from './kind';
import { ImageCollage, memoryImages } from './Gallery';
import { DueBadge, TodoCheck, TodoLabel } from './todo';
import { storeName } from './Shopping';

export interface MemoryCardProps {
  memory: Memory;
  collections?: Collection[];
  /** Address book for "for whom"; by default — from AppFrame */
  contacts?: Contact[];
  onOpen?: (m: Memory) => void;
  onToggleFavorite?: (m: Memory) => void;
  onToggleTodo?: (m: Memory) => void;
  onRetry?: (m: Memory) => void;
  /** Selection mode: the card shows a checkbox */
  selectable?: boolean;
  selected?: boolean;
  onSelect?: (m: Memory) => void;
  /** Show relevance and the matched snippet (search result) */
  showScore?: boolean;
}

/** **word** → match highlight */
export function Highlight({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className="rounded bg-accent/15 px-0.5 text-ink">
            {p}
          </mark>
        ) : (
          p
        )
      )}
    </>
  );
}

/**
 * The card's text: the AI summary once there is one (it says what the thing is; a page's own
 * description is often a slogan, and X gives none); a note or an answer keeps its own words
 */
export function cardText(memory: Memory): string | undefined {
  return showsSummary(memory) ? memory.summary!.trim() : memory.excerpt;
}

/** The card shows the AI summary, and all of it (a few sentences): not a note, not an answer */
export function showsSummary(memory: Memory): boolean {
  return memory.kind !== 'note' && memory.kind !== 'answer' && !!memory.summary?.trim();
}

function Cover({ memory }: { memory: Memory }) {
  const images = memoryImages(memory);
  if (!images.length) return null;
  if (images.length > 1) return <ImageCollage images={images} />;
  const ratio =
    memory.kind === 'image'
      ? memory.imageAspect ?? 1
      : memory.kind === 'product'
        ? 1
        : Math.max(memory.imageAspect ?? 1.6, 1.6);
  return (
    <div
      className={cn('relative overflow-hidden', memory.kind === 'product' ? 'bg-white' : 'bg-surface-2')}
      style={{ aspectRatio: String(ratio) }}
    >
      <img
        src={memory.image}
        alt=""
        loading="lazy"
        className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
      />
      {memory.kind === 'product' && memory.product?.price !== undefined && (
        <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-surface/95 px-2 py-1 text-sm font-semibold tabular-nums text-ink shadow-card backdrop-blur">
          {formatPrice(memory.product.price, memory.product.currency)}
        </span>
      )}
    </div>
  );
}

/** Saved AI answer: the question as the title, the answer, and where it came from */
function AnswerBody({ memory }: { memory: Memory }) {
  const sources = memory.answer?.sources ?? [];
  const fromMemory = sources.filter((s) => s.memoryId).length;
  const fromWeb = sources.length - fromMemory;
  return (
    <div className="border-b border-accent/10 bg-gradient-to-br from-accent-soft to-surface px-3.5 pb-3 pt-3.5">
      <div className="mb-2 inline-flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-accent">
        <Sparkles className="size-3" />
        AI answer
      </div>
      <p className="font-display text-[17px] font-semibold leading-snug text-ink">“{memory.answer?.question ?? memory.title}”</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5 text-2xs font-medium">
        {fromMemory > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-surface/80 px-2 py-0.5 text-ink-2">
            <BrainCircuit className="size-3 text-accent" />
            {fromMemory} from memory
          </span>
        )}
        {fromWeb > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-surface/80 px-2 py-0.5 text-ink-2">
            <Globe className="size-3 text-kind-link" />
            {fromWeb} from the web
          </span>
        )}
      </div>
    </div>
  );
}

function FileTile({ memory }: { memory: Memory }) {
  const ext = memory.fileName?.split('.').pop()?.toUpperCase() ?? 'FILE';
  return (
    <div className="flex items-center gap-3 rounded-xl bg-kind-file-soft p-3">
      <div className="relative flex h-12 w-10 shrink-0 items-end justify-center rounded-md bg-surface pb-1 shadow-card">
        <span className="absolute right-0 top-0 size-3 rounded-bl-md bg-kind-file/20" />
        <span className="text-[9px] font-bold tracking-wide text-kind-file">{ext}</span>
      </div>
      <div className="min-w-0">
        <div className="truncate text-[13px] font-medium text-ink">{memory.fileName}</div>
        <div className="text-xs text-ink-3">{memory.fileSize}</div>
      </div>
    </div>
  );
}

export function MemoryCard({
  memory,
  collections = [],
  contacts: contactsProp,
  onOpen,
  onToggleFavorite,
  onToggleTodo,
  onRetry,
  selectable,
  selected,
  onSelect,
  showScore,
}: MemoryCardProps) {
  const app = useAppData();
  const contacts = contactsProp ?? app?.contacts ?? [];
  const isNote = memory.kind === 'note';
  const isAnswer = memory.kind === 'answer';
  const text = cardText(memory);
  const memoryCollections = collections.filter((c) => memory.collectionIds.includes(c.id));
  const people = contactsByIds(contacts, memory.forContactIds);
  const [todoDone, setTodoDone] = useState(!!memory.todo?.done);
  const handleClick = () => (selectable ? onSelect?.(memory) : onOpen?.(memory));
  const hasCover = memory.kind !== 'file' && !isAnswer && memoryImages(memory).length > 0;

  return (
    <article
      onClick={handleClick}
      className={cn(
        'group relative cursor-pointer overflow-hidden rounded-2xl border bg-surface transition-all duration-200',
        'hover:-translate-y-0.5 hover:shadow-lift',
        selected ? 'border-accent ring-2 ring-accent/40' : 'border-line shadow-card',
        isNote && 'bg-gradient-to-b from-kind-note-soft/60 to-surface'
      )}
    >
      {hasCover && <Cover memory={memory} />}
      {isAnswer && <AnswerBody memory={memory} />}

      {/* Selection */}
      {selectable && (
        <span
          className={cn(
            'absolute left-3 top-3 z-10 flex size-6 items-center justify-center rounded-full border-2 transition-all [&_svg]:size-3.5',
            selected ? 'border-accent bg-accent text-accent-ink' : 'border-white/90 bg-black/20 text-transparent backdrop-blur'
          )}
        >
          <Check strokeWidth={3} />
        </span>
      )}

      {/* Favorite */}
      {!selectable && (
        <button
          aria-label={memory.favorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite?.(memory);
          }}
          className={cn(
            'absolute right-2.5 top-2.5 z-10 flex size-8 items-center justify-center rounded-full transition-all [&_svg]:size-4',
            memory.image ? 'bg-black/25 text-white backdrop-blur-md' : 'bg-surface-2 text-ink-3',
            memory.favorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 max-sm:opacity-0'
          )}
        >
          <Star className={cn(memory.favorite && 'fill-amber-400 text-amber-400')} />
        </button>
      )}

      <div className="p-3.5">
        {memory.kind === 'file' && (
          <div className="mb-3">
            <FileTile memory={memory} />
          </div>
        )}

        {showScore && memory.score !== undefined && (
          <div className="mb-2 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(memory.score * 100)}%` }} />
            </div>
            <span className="text-2xs font-semibold tabular-nums text-accent">{Math.round(memory.score * 100)}%</span>
          </div>
        )}

        {(memory.kind === 'link' || memory.kind === 'product') && (memory.url || storeName(memory)) && (
          <div className="mb-1.5 flex items-center gap-1.5 text-xs text-ink-3">
            {memory.url && (
              <img
                src={`https://www.google.com/s2/favicons?domain=${domain(memory.url)}&sz=32`}
                alt=""
                className="size-3.5 rounded-sm"
              />
            )}
            <span className="truncate">{memory.kind === 'product' ? storeName(memory) : domain(memory.url)}</span>
          </div>
        )}

        {!isAnswer && (
          <h3
            className={cn(
              'text-ink',
              isNote ? 'font-display text-[17px] font-semibold leading-snug' : 'text-[15px] font-semibold leading-snug',
              'line-clamp-2',
              !hasCover && memory.kind !== 'file' && 'pr-8',
              memory.kind === 'product' && todoDone && 'line-through decoration-ink-3/60'
            )}
          >
            {memory.title}
          </h3>
        )}

        {showScore && memory.highlight ? (
          <p className="mt-1.5 line-clamp-3 text-[13px] leading-5 text-ink-2">
            <Highlight text={memory.highlight} />
          </p>
        ) : (
          text && (
            <p
              className={cn(
                'text-[13px] leading-5 text-ink-2',
                isAnswer ? 'line-clamp-4' : 'mt-1.5',
                isNote ? 'line-clamp-5' : !isAnswer && !showsSummary(memory) && 'line-clamp-2'
              )}
            >
              {text}
            </p>
          )
        )}

        {/* To-do: checkbox right on the card */}
        {memory.todo && (
          <div
            className={cn(
              'mt-3 flex items-center gap-2 overflow-hidden rounded-xl px-2 py-1.5',
              todoDone ? 'bg-success-soft/60' : 'bg-surface-2'
            )}
          >
            <TodoCheck
              verb={memory.todo.verb}
              done={todoDone}
              size="sm"
              onToggle={() => {
                setTodoDone((d) => !d);
                onToggleTodo?.(memory);
              }}
            />
            <TodoLabel verb={memory.todo.verb} done={todoDone} />
            {memory.todo.due && !todoDone && <DueBadge due={memory.todo.due} className="ml-auto h-5 px-1.5 text-2xs" />}
          </div>
        )}
        {!memory.todo && people.length > 0 && (
          <div className="mt-2.5">
            <ForLabel people={people} />
          </div>
        )}

        {memory.status === 'processing' && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent">
            <Sparkles className="size-3.5 animate-pulse" />
            AI is processing…
          </div>
        )}
        {memory.status === 'failed' && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-danger-soft px-2.5 py-1.5 text-xs font-medium text-danger">
            <AlertTriangle className="size-3.5" />
            <span className="flex-1 truncate" title={memory.error}>Processing failed</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRetry?.(memory);
              }}
              className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
            >
              <RotateCw className="size-3" />
              Retry
            </button>
          </div>
        )}

        <footer className="mt-3 flex items-center gap-2 text-xs text-ink-3">
          <KindIcon kind={memory.kind} size="sm" />
          <span className="truncate">{formatRelative(memory.createdAt)}</span>
          <span className="ml-auto flex items-center gap-1">
            {memory.todo && people.length > 0 && (
              <span className="mr-1">
                <AvatarStack people={people} size={18} max={2} />
              </span>
            )}
            {memoryCollections.slice(0, 3).map((c) => (
              <span key={c.id} title={c.name} className="text-sm leading-none">
                {c.emoji}
              </span>
            ))}
          </span>
        </footer>
      </div>
    </article>
  );
}

/** Compact row for the List view */
export function MemoryRow({
  memory,
  onOpen,
  selectable,
  selected,
  onSelect,
  trailing,
}: Pick<MemoryCardProps, 'memory' | 'onOpen' | 'selectable' | 'selected' | 'onSelect'> & { trailing?: ReactNode }) {
  return (
    <div
      onClick={() => (selectable ? onSelect?.(memory) : onOpen?.(memory))}
      className={cn(
        'group flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-surface-2',
        selected && 'bg-accent-soft hover:bg-accent-soft'
      )}
    >
      {selectable && (
        <span
          className={cn(
            'flex size-5 shrink-0 items-center justify-center rounded-md border-2 [&_svg]:size-3',
            selected ? 'border-accent bg-accent text-accent-ink' : 'border-line-strong text-transparent'
          )}
        >
          <Check strokeWidth={3} />
        </span>
      )}
      {memory.image ? (
        <img src={memory.image} alt="" className="size-11 shrink-0 rounded-lg object-cover" />
      ) : (
        <KindIcon kind={memory.kind} size="lg" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium text-ink">{memory.title}</span>
          {memory.favorite && <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-ink-3">
          {memory.todo ? (
            <TodoLabel verb={memory.todo.verb} done={memory.todo.done} className="font-medium" />
          ) : (
            <span>{kindMeta[memory.kind].label}</span>
          )}
          {memory.product?.price !== undefined && (
            <>
              <span>·</span>
              <span className="font-medium text-ink-2">{formatPrice(memory.product.price, memory.product.currency)}</span>
            </>
          )}
          <span>·</span>
          <span>{memory.url ? domain(memory.url) : formatRelative(memory.createdAt)}</span>
          {memory.tags.slice(0, 2).map((t) => (
            <span key={t} className="hidden sm:inline">
              · #{t}
            </span>
          ))}
        </div>
      </div>
      {trailing ??
        (memory.url && (
          <span className="hidden shrink-0 text-xs text-ink-3 sm:block">{formatRelative(memory.createdAt)}</span>
        ))}
    </div>
  );
}

export function MemoryCardSkeleton({ tall }: { tall?: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className={cn('animate-pulse bg-surface-2', tall ? 'h-56' : 'h-36')} />
      <div className="space-y-2 p-3.5">
        <div className="h-4 w-4/5 animate-pulse rounded bg-surface-2" />
        <div className="h-3 w-3/5 animate-pulse rounded bg-surface-2" />
      </div>
    </div>
  );
}
