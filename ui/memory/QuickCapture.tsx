'use client';

import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import { ArrowUp, Camera, Globe, NotebookPen, Paperclip, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { domain } from '../lib/format';
import { IconButton } from '../primitives/Button';

export interface CaptureDraft {
  kind: 'link' | 'note';
  value: string;
  note?: string;
}

/**
 * Quick capture in the feed: paste a link or jot a thought → Enter.
 * The type is detected automatically; files via drag & drop or the paperclip.
 */
export function QuickCapture({
  onSubmit,
  onAttach,
  onOpenFull,
  autoFocus,
}: {
  /** A rejected promise puts the text back */
  onSubmit?: (d: CaptureDraft) => void | Promise<unknown>;
  /** Photo / file buttons, or files dropped onto the box */
  onAttach?: (kind: 'image' | 'file', files?: File[]) => void;
  /** Open the full form (collections, tags) */
  onOpenFull?: () => void;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    const down = () => (pressed.current = true);
    const up = () => (pressed.current = false);
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up);
    };
  }, []);
  /**
   * A click elsewhere blurs the box on pointerdown. Collapsing right then would shift the feed under the pointer
   * and the click would land on another element — so wait until the pointer is released and the click is done.
   */
  const onBlur = (e: FocusEvent) => {
    if (root.current?.contains(e.relatedTarget as Node | null)) return;
    const collapse = () => setFocused(!!root.current?.contains(document.activeElement));
    if (pressed.current) window.addEventListener('pointerup', () => setTimeout(collapse, 0), { once: true });
    else collapse();
  };

  const isUrl = useMemo(() => /^https?:\/\/\S+$/i.test(value.trim()), [value]);
  const expanded = focused || value.length > 0;

  const submit = () => {
    if (!value.trim()) return;
    const [v, n] = [value, note];
    const done = onSubmit?.({ kind: isUrl ? 'link' : 'note', value: value.trim(), note: note.trim() || undefined });
    setValue('');
    setNote('');
    if (done instanceof Promise)
      done.catch(() => {
        setValue(v);
        setNote(n);
      });
  };

  return (
    <div
      ref={root}
      onFocus={(e) => e.target.matches('textarea, input') && setFocused(true)}
      onBlur={onBlur}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (!files.length) return;
        onAttach?.(files.every((f) => f.type.startsWith('image/')) ? 'image' : 'file', files);
      }}
      className={cn(
        'relative rounded-2xl border bg-surface transition-all duration-200',
        expanded ? 'border-line-strong shadow-lift' : 'border-line shadow-card hover:border-line-strong',
        dragging && 'border-accent ring-4 ring-accent/15'
      )}
    >
      {dragging && (
        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-accent-soft/90 text-sm font-medium text-accent">
          Drop to save the file
        </div>
      )}

      <div className="flex items-start gap-3 p-3 pl-4">
        <span
          className={cn(
            'mt-1.5 flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors [&_svg]:size-4',
            isUrl ? 'bg-kind-link-soft text-kind-link' : 'bg-kind-note-soft text-kind-note'
          )}
        >
          {isUrl ? <Globe /> : <NotebookPen />}
        </span>
        <textarea
          ref={ref}
          rows={expanded ? 2 : 1}
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (!e.shiftKey && isUrl))) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="What do you want to remember? Paste a link, jot a thought, or drop a file"
          aria-label="What do you want to remember?"
          className="min-h-[40px] flex-1 resize-none bg-transparent py-2 text-[15px] leading-6 text-ink placeholder:text-ink-3 focus:outline-none"
        />
      </div>

      {expanded && (
        <div className="animate-fade-in px-4 pb-1">
          {isUrl && (
            <div className="mb-2 ml-10 inline-flex items-center gap-2 rounded-lg bg-kind-link-soft px-2.5 py-1 text-xs font-medium text-kind-link">
              <img src={`https://www.google.com/s2/favicons?domain=${domain(value)}&sz=32`} alt="" className="size-3.5" />
              I’ll save the page from {domain(value)} — AI will read it and summarize
            </div>
          )}
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why does it matter? (optional — helps you find it later)"
            className="ml-10 w-[calc(100%-2.5rem)] border-t border-dashed border-line bg-transparent py-2.5 text-[13px] text-ink-2 placeholder:text-ink-3 focus:outline-none"
          />
        </div>
      )}

      <div className="flex items-center gap-1 border-t border-line px-2 py-1.5">
        <IconButton label="Photo" size="sm" onClick={() => onAttach?.('image')}>
          <Camera />
        </IconButton>
        <IconButton label="File" size="sm" onClick={() => onAttach?.('file')}>
          <Paperclip />
        </IconButton>
        <button
          onClick={onOpenFull}
          className="ml-1 hidden rounded-lg px-2 py-1 text-xs font-medium text-ink-3 hover:bg-surface-2 hover:text-ink sm:block"
        >
          Full form
        </button>
        <div className="ml-auto flex items-center gap-2">
          {value && (
            <>
              <span className="hidden text-xs text-ink-3 sm:block">{isUrl ? 'Enter' : '⌘ Enter'} to save</span>
              <IconButton label="Clear" size="sm" onClick={() => setValue('')}>
                <X />
              </IconButton>
            </>
          )}
          <button
            onClick={submit}
            disabled={!value.trim()}
            aria-label="Save"
            className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-ink transition-all hover:bg-accent-strong disabled:bg-surface-3 disabled:text-ink-3"
          >
            <ArrowUp className="size-4" strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </div>
  );
}
