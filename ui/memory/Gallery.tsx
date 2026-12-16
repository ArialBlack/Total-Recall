'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Check, ChevronLeft, ChevronRight, Images, Sparkles, Star, X } from 'lucide-react';
import type { Memory, MemoryImage } from '../types';
import { cn } from '../lib/cn';
import { formatRelative } from '../lib/format';
import { Portal } from '../primitives/Overlay';

/** All photos of a memory: `images`, or the single cover */
export function memoryImages(m: Memory): MemoryImage[] {
  if (m.images?.length) return m.images;
  return m.image ? [{ src: m.image, aspect: m.imageAspect }] : [];
}

function Img({ src, className }: { src: string; className?: string }) {
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className={cn('size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]', className)}
    />
  );
}

/**
 * Card collage for a multi-photo memory:
 * 2 — side by side · 3 — one large + two · 4+ — 2×2 with "+N" on the last tile.
 */
export function ImageCollage({ images }: { images: MemoryImage[] }) {
  const n = images.length;
  const rest = n - 4;
  if (n === 2) {
    return (
      <div className="grid aspect-[4/3] grid-cols-2 gap-0.5 overflow-hidden bg-surface">
        {images.map((im) => (
          <div key={im.src} className="overflow-hidden bg-surface-2">
            <Img src={im.src} />
          </div>
        ))}
      </div>
    );
  }
  if (n === 3) {
    return (
      <div className="grid aspect-[4/3] grid-cols-[1.4fr_1fr] grid-rows-2 gap-0.5 overflow-hidden bg-surface">
        <div className="row-span-2 overflow-hidden bg-surface-2">
          <Img src={images[0].src} />
        </div>
        {images.slice(1).map((im) => (
          <div key={im.src} className="overflow-hidden bg-surface-2">
            <Img src={im.src} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid aspect-square grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden bg-surface">
      {images.slice(0, 4).map((im, i) => (
        <div key={im.src} className="relative overflow-hidden bg-surface-2">
          <Img src={im.src} />
          {i === 3 && rest > 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-lg font-semibold text-white backdrop-blur-[1px]">
              +{rest}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** "⧉ 5" — photo count on a cover */
export function PhotoCount({ count, className }: { count: number; className?: string }) {
  if (count < 2) return null;
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-full bg-black/45 px-2 text-xs font-semibold text-white backdrop-blur-md [&_svg]:size-3.5',
        className
      )}
    >
      <Images />
      {count}
    </span>
  );
}

/* ================= Memory page: gallery + lightbox ================= */

/**
 * Photos on the memory page.
 * 1 — as is · 2 — two columns · 3+ — bento: a large first photo and a grid,
 * "+N" on the last visible tile. Click — full-screen view.
 */
export function MemoryGallery({ images, title }: { images: MemoryImage[]; title?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const n = images.length;
  const visible = n > 5 ? images.slice(0, 5) : images;
  const rest = n - visible.length;

  const tile = (im: MemoryImage, i: number, className?: string) => (
    <button
      key={im.src}
      onClick={() => setOpen(i)}
      className={cn('group relative overflow-hidden bg-surface-2 focus-visible:ring-offset-0', className)}
    >
      <Img src={im.src} />
      {i === visible.length - 1 && rest > 0 && (
        <span className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-white">
          <span className="text-2xl font-semibold">+{rest}</span>
          <span className="text-xs opacity-80">more photos</span>
        </span>
      )}
    </button>
  );

  return (
    <>
      <figure className="mt-6 overflow-hidden rounded-3xl border border-line bg-surface shadow-card">
        {n === 1 && (
          <button onClick={() => setOpen(0)} className="group block w-full">
            <img src={images[0].src} alt="" className="max-h-[640px] w-full object-cover" />
          </button>
        )}
        {n === 2 && <div className="grid aspect-[2/1] grid-cols-2 gap-1">{images.map((im, i) => tile(im, i))}</div>}
        {n === 3 && (
          <div className="grid aspect-[3/2] grid-cols-[2fr_1fr] grid-rows-2 gap-1">
            {tile(images[0], 0, 'row-span-2')}
            {tile(images[1], 1)}
            {tile(images[2], 2)}
          </div>
        )}
        {n >= 4 && (
          <div
            className={cn(
              'grid aspect-[3/2] gap-1',
              visible.length === 4 ? 'grid-cols-3 grid-rows-2' : 'grid-cols-4 grid-rows-2'
            )}
          >
            {visible.map((im, i) => tile(im, i, i === 0 ? 'col-span-2 row-span-2' : undefined))}
          </div>
        )}
        {n > 1 && (
          <figcaption className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-xs text-ink-3">
            <span className="inline-flex items-center gap-1.5">
              <Images className="size-3.5" />
              {n} photos
            </span>
            <button onClick={() => setOpen(0)} className="font-medium text-accent hover:underline">
              View all
            </button>
          </figcaption>
        )}
      </figure>
      {open !== null && <Lightbox images={images} index={open} title={title} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Full-screen view: arrows/keyboard, counter, caption, thumbnail strip */
export function Lightbox({
  images,
  index: initial = 0,
  title,
  onClose,
}: {
  images: MemoryImage[];
  index?: number;
  title?: string;
  onClose: () => void;
}) {
  const [i, setI] = useState(initial);
  const n = images.length;
  const go = (d: number) => setI((x) => (x + d + n) % n);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setI((x) => (x + 1) % n);
      if (e.key === 'ArrowLeft') setI((x) => (x - 1 + n) % n);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [n, onClose]);

  const im = images[i];
  return (
    <Portal>
      <div className="fixed inset-0 z-[60] flex animate-fade-in flex-col bg-black/95 text-white">
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            {title && <div className="truncate text-sm font-medium">{title}</div>}
            <div className="text-xs tabular-nums text-white/60">
              {i + 1} / {n}
            </div>
          </div>
          <button aria-label="Close" onClick={onClose} className="flex size-10 items-center justify-center rounded-full hover:bg-white/10">
            <X className="size-5" />
          </button>
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16">
          <img key={im.src} src={im.src} alt="" className="max-h-full max-w-full animate-fade-in rounded-lg object-contain" />
          {n > 1 && (
            <>
              <button
                aria-label="Previous photo"
                onClick={() => go(-1)}
                className="absolute left-2 flex size-11 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 sm:left-4"
              >
                <ChevronLeft className="size-6" />
              </button>
              <button
                aria-label="Next photo"
                onClick={() => go(1)}
                className="absolute right-2 flex size-11 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 sm:right-4"
              >
                <ChevronRight className="size-6" />
              </button>
            </>
          )}
        </div>

        {im.caption && <p className="px-6 pt-3 text-center text-sm text-white/80">{im.caption}</p>}

        {n > 1 && (
          <div className="flex justify-center gap-1.5 overflow-x-auto px-4 py-4 scrollbar-none">
            {images.map((x, j) => (
              <button
                key={x.src}
                onClick={() => setI(j)}
                aria-label={`Photo ${j + 1}`}
                className={cn(
                  'size-14 shrink-0 overflow-hidden rounded-lg transition-all',
                  j === i ? 'ring-2 ring-white' : 'opacity-50 hover:opacity-90'
                )}
              >
                <img src={x.src} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </Portal>
  );
}

/* ================= Photo views for the feed / collections ================= */

interface PhotoViewProps {
  items: Memory[];
  onOpen?: (m: Memory) => void;
  selectable?: boolean;
  selectedIds?: string[];
  onSelect?: (m: Memory) => void;
}

function useColumns(ref: RefObject<HTMLDivElement | null>) {
  const [cols, setCols] = useState(2);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width;
      setCols(w >= 1200 ? 5 : w >= 900 ? 4 : w >= 600 ? 3 : 2);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return cols;
}

function SelectMark({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        'absolute left-2.5 top-2.5 z-10 flex size-6 items-center justify-center rounded-full border-2 transition-all [&_svg]:size-3.5',
        on ? 'border-accent bg-accent text-accent-ink' : 'border-white/90 bg-black/20 text-transparent backdrop-blur'
      )}
    >
      <Check strokeWidth={3} />
    </span>
  );
}

/**
 * Pinterest-style wall: photos only, natural proportions, no card chrome.
 * Title and date appear on hover; multi-photo memories show a counter.
 */
export function PhotoWall({ items, onOpen, selectable, selectedIds = [], onSelect }: PhotoViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const cols = useColumns(ref);
  const columns = useMemo(() => {
    const out: Memory[][] = Array.from({ length: cols }, () => []);
    const h = new Array(cols).fill(0);
    for (const m of items) {
      const i = h.indexOf(Math.min(...h));
      out[i].push(m);
      h[i] += 1 / (memoryImages(m)[0]?.aspect ?? 1);
    }
    return out;
  }, [items, cols]);

  return (
    <div ref={ref} className="flex items-start gap-2 sm:gap-3">
      {columns.map((col, ci) => (
        <div key={ci} className="flex min-w-0 flex-1 flex-col gap-2 sm:gap-3">
          {col.map((m) => {
            const imgs = memoryImages(m);
            const sel = selectedIds.includes(m.id);
            return (
              <button
                key={m.id}
                onClick={() => (selectable ? onSelect?.(m) : onOpen?.(m))}
                style={{ aspectRatio: String(imgs[0]?.aspect ?? 1) }}
                className={cn(
                  'group relative block w-full overflow-hidden rounded-2xl bg-surface-2 text-left',
                  sel && 'ring-[3px] ring-accent ring-offset-2 ring-offset-canvas'
                )}
              >
                {imgs[0] && <Img src={imgs[0].src} />}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0 opacity-0 transition-opacity group-hover:opacity-100 max-sm:hidden" />
                <div className="absolute inset-x-0 bottom-0 translate-y-1 p-3 opacity-0 transition-all group-hover:translate-y-0 group-hover:opacity-100 max-sm:hidden">
                  <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-white">{m.title}</div>
                  <div className="mt-0.5 text-2xs text-white/70">{formatRelative(m.createdAt)}</div>
                </div>
                <span className="absolute right-2 top-2 flex items-center gap-1">
                  {m.favorite && (
                    <span className="flex size-6 items-center justify-center rounded-full bg-black/40 backdrop-blur-md">
                      <Star className="size-3.5 fill-amber-400 text-amber-400" />
                    </span>
                  )}
                  <PhotoCount count={imgs.length} />
                </span>
                {m.status === 'processing' && (
                  <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-2xs font-medium text-white backdrop-blur">
                    <Sparkles className="size-3 animate-pulse" />
                    Processing
                  </span>
                )}
                {selectable && <SelectMark on={sel} />}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

/** Gallery-app grid: square tiles grouped by month */
export function PhotoMonths({ items, onOpen, selectable, selectedIds = [], onSelect }: PhotoViewProps) {
  const groups = useMemo(() => {
    const map = new Map<string, Memory[]>();
    for (const m of [...items].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))) {
      const key = monthLabel.format(new Date(m.createdAt));
      map.set(key, [...(map.get(key) ?? []), m]);
    }
    return [...map.entries()];
  }, [items]);

  return (
    <div className="space-y-8">
      {groups.map(([month, list]) => (
        <section key={month}>
          <h3 className="mb-3 flex items-baseline gap-2">
            <span className="font-display text-lg font-semibold text-ink">{month}</span>
            <span className="text-xs text-ink-3">
              {list.reduce((s, m) => s + Math.max(memoryImages(m).length, 1), 0)} photos
            </span>
          </h3>
          <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-7">
            {list.map((m) => {
              const imgs = memoryImages(m);
              const sel = selectedIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  onClick={() => (selectable ? onSelect?.(m) : onOpen?.(m))}
                  title={m.title}
                  className={cn(
                    'group relative aspect-square overflow-hidden rounded-lg bg-surface-2',
                    sel && 'ring-[3px] ring-inset ring-accent'
                  )}
                >
                  {imgs[0] && <Img src={imgs[0].src} />}
                  <PhotoCount count={imgs.length} className="absolute right-1.5 top-1.5 h-5 px-1.5 text-2xs" />
                  {selectable && <SelectMark on={sel} />}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
