'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../lib/cn';
import { useHydrated, useResetOn } from '../lib/hooks';
import { IconButton } from './Button';

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
}

export function Portal({ children }: { children: ReactNode }) {
  return useHydrated() ? createPortal(children, document.body) : null;
}

/**
 * Responsive dialog: centered window on desktop, bottom sheet on mobile.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  hideClose,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  hideClose?: boolean;
}) {
  useEscape(open, onClose);
  const titleId = useId();
  const descriptionId = useId();
  if (!open) return null;
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
        <div className="absolute inset-0 animate-fade-in bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          aria-describedby={description ? descriptionId : undefined}
          className={cn(
            'relative flex max-h-[92vh] w-full flex-col overflow-hidden bg-surface shadow-pop',
            'animate-slide-up rounded-t-3xl sm:animate-scale-in sm:rounded-3xl',
            size === 'sm' && 'sm:max-w-md',
            size === 'md' && 'sm:max-w-xl',
            size === 'lg' && 'sm:max-w-3xl'
          )}
        >
          <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" />
          {(title || !hideClose) && (
            <div className="flex items-start gap-3 px-5 pb-2 pt-4 sm:px-6 sm:pt-5">
              <div className="min-w-0 flex-1">
                {title && (
                  <h2 id={titleId} className="font-display text-xl font-semibold text-ink">
                    {title}
                  </h2>
                )}
                {description && (
                  <p id={descriptionId} className="mt-1 text-sm text-ink-3">
                    {description}
                  </p>
                )}
              </div>
              {!hideClose && (
                <IconButton label="Close" size="sm" onClick={onClose} className="-mr-1 -mt-0.5">
                  <X />
                </IconButton>
              )}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 sm:px-6">{children}</div>
          {footer && (
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3.5 pb-safe sm:px-6">
              {footer}
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}

/** Right-side panel (desktop) / full-screen sheet (mobile) */
export function Drawer({
  open,
  onClose,
  children,
  width = 420,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex justify-end">
        <div className="absolute inset-0 animate-fade-in bg-black/30" onClick={onClose} />
        <div
          style={{ ['--w' as string]: `${width}px` }}
          className="relative flex h-full w-full animate-slide-in-right flex-col bg-surface shadow-pop sm:w-[var(--w)] sm:border-l sm:border-line"
        >
          {children}
        </div>
      </div>
    </Portal>
  );
}

/** Simple dropdown menu */
export function Menu({
  trigger,
  children,
  align = 'right',
  side = 'bottom',
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode;
  align?: 'left' | 'right';
  /** top — for triggers at the bottom of the screen (the user menu in the sidebar) */
  side?: 'top' | 'bottom';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEscape(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div
          role="menu"
          onClick={() => setOpen(false)}
          className={cn(
            'absolute z-40 min-w-[220px] animate-scale-in rounded-2xl border border-line bg-surface p-1.5 shadow-pop',
            side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
            align === 'right' ? 'right-0' : 'left-0',
            side === 'top'
              ? align === 'right' ? 'origin-bottom-right' : 'origin-bottom-left'
              : align === 'right' ? 'origin-top-right' : 'origin-top-left'
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Popover: like Menu, but clicks inside don't close it (date pickers, forms).
 * Rendered in a portal with fixed positioning, so scrolling containers
 * (dialogs, side panels) don't clip it; flips up when there's no room below.
 * Content gets `close` to close it explicitly.
 */
export function Popover({
  trigger,
  children,
  align = 'right',
  side = 'bottom',
  defaultOpen = false,
  className,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  /** Preferred side; flips automatically */
  side?: 'top' | 'bottom';
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEscape(open, () => setOpen(false));
  // Measured afresh on every opening
  useResetOn(open, () => {
    if (!open) setPos(null);
  });

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const w = p.offsetWidth;
      const h = p.offsetHeight;
      const gap = 6;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const roomBelow = vh - a.bottom;
      const up = side === 'top' ? a.top > h + gap || roomBelow < h + gap : roomBelow < h + gap && a.top > roomBelow;
      let left = align === 'right' ? a.right - w : a.left;
      left = Math.max(8, Math.min(left, vw - w - 8));
      const top = up ? Math.max(8, a.top - h - gap) : Math.min(a.bottom + gap, vh - h - 8);
      setPos({ top, left, up });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, align, side]);

  return (
    <div ref={anchor} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open &&
        // Opened only after a click, so document exists — portal right away to measure in the same commit
        createPortal(
          <div
            ref={panel}
            // Clicks inside must not reach parents (rows that open a memory on click)
            onClick={(e) => e.stopPropagation()}
            style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
            className={cn(
              'fixed z-[70] max-h-[calc(100vh-16px)] overflow-y-auto rounded-2xl border border-line bg-surface p-2 shadow-pop',
              pos && 'animate-scale-in',
              pos?.up ? 'origin-bottom' : 'origin-top',
              className
            )}
          >
            {children(() => setOpen(false))}
          </div>,
          document.body
        )}
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  onClick,
  danger,
  shortcut,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors [&_svg]:size-4',
        danger ? 'text-danger hover:bg-danger-soft' : 'text-ink hover:bg-surface-2'
      )}
    >
      <span className={cn(!danger && 'text-ink-3')}>{icon}</span>
      <span className="flex-1">{children}</span>
      {shortcut && <span className="text-xs text-ink-3">{shortcut}</span>}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="my-1 h-px bg-line" />;
}

/** Toast notification */
export function Toast({ children, action, icon }: { children: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex animate-slide-up items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-canvas shadow-pop [&_svg]:size-4">
      {icon}
      <span className="flex-1">{children}</span>
      {action}
    </div>
  );
}
