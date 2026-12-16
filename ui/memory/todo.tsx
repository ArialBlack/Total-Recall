'use client';

import {
  BookOpen,
  CalendarClock,
  Check,
  ChefHat,
  Clapperboard,
  Gamepad2,
  Headphones,
  ListTodo,
  MapPin,
  ShoppingBag,
  type LucideIcon,
} from 'lucide-react';
import type { TodoVerb } from '../types';
import { cn } from '../lib/cn';
import { dueTone, formatDue } from '../lib/format';

/** Verb → wording before and after. "Watch" → "To watch" → "Watched" */
export const todoMeta: Record<TodoVerb, { verb: string; todo: string; done: string; icon: LucideIcon }> = {
  do: { verb: 'Do', todo: 'To do', done: 'Done', icon: ListTodo },
  watch: { verb: 'Watch', todo: 'To watch', done: 'Watched', icon: Clapperboard },
  read: { verb: 'Read', todo: 'To read', done: 'Read', icon: BookOpen },
  play: { verb: 'Play', todo: 'To play', done: 'Played', icon: Gamepad2 },
  listen: { verb: 'Listen', todo: 'To listen', done: 'Listened', icon: Headphones },
  buy: { verb: 'Buy', todo: 'To buy', done: 'Bought', icon: ShoppingBag },
  visit: { verb: 'Visit', todo: 'To visit', done: 'Visited', icon: MapPin },
  cook: { verb: 'Cook', todo: 'To cook', done: 'Cooked', icon: ChefHat },
};

export const todoVerbs = Object.keys(todoMeta) as TodoVerb[];

export { suggestVerb } from '../lib/todo';

/** Round checkbox: empty → done (green with a check) */
export function TodoCheck({
  done,
  onToggle,
  verb = 'do',
  size = 'md',
  className,
}: {
  done: boolean;
  onToggle?: () => void;
  verb?: TodoVerb;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <button
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `Mark as not ${todoMeta[verb].done.toLowerCase()}` : `Mark as ${todoMeta[verb].done.toLowerCase()}`}
      title={done ? todoMeta[verb].done : `Mark as ${todoMeta[verb].done.toLowerCase()}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle?.();
      }}
      className={cn(
        'group/check flex shrink-0 items-center justify-center rounded-full border-2 transition-all active:scale-90',
        size === 'sm' && 'size-5 [&_svg]:size-3',
        size === 'md' && 'size-6 [&_svg]:size-3.5',
        size === 'lg' && 'size-7 [&_svg]:size-4',
        done
          ? 'border-success bg-success text-white'
          : 'border-line-strong bg-surface text-transparent hover:border-success hover:text-success/60',
        className
      )}
    >
      <Check strokeWidth={3} />
    </button>
  );
}

/** Deadline badge; red when overdue, amber when it's close */
export function DueBadge({ due, done, className }: { due: string; done?: boolean; className?: string }) {
  const tone = dueTone(due);
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium [&_svg]:size-3',
        done && 'bg-surface-2 text-ink-3 line-through',
        !done && tone === 'overdue' && 'bg-danger-soft text-danger',
        !done && tone === 'soon' && 'bg-kind-note-soft text-kind-note',
        !done && tone === 'later' && 'bg-surface-2 text-ink-2',
        className
      )}
    >
      <CalendarClock />
      {formatDue(due)}
    </span>
  );
}

/** "To watch" / "Watched" with the verb icon */
export function TodoLabel({ verb, done, className }: { verb: TodoVerb; done: boolean; className?: string }) {
  const meta = todoMeta[verb];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold [&_svg]:size-3.5 [&_svg]:shrink-0',
        done ? 'text-success' : 'text-ink',
        className
      )}
    >
      <meta.icon />
      {done ? meta.done : meta.todo}
    </span>
  );
}
