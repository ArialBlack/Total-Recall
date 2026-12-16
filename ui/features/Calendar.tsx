'use client';

import { useState, type ReactNode } from 'react';
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { addDays, dueDate, dueTone, formatDue, isoDay, sameDay } from '../lib/format';
import { IconButton } from '../primitives/Button';
import { Popover } from '../primitives/Overlay';

const monthTitle = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** 6 weeks × 7 days for the month, weeks start on Monday */
export function monthDays(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const shift = (first.getDay() + 6) % 7;
  const start = addDays(first, -shift);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function MonthHeader({
  month,
  onChange,
  size = 'md',
  extra,
}: {
  month: Date;
  onChange: (d: Date) => void;
  size?: 'sm' | 'md';
  extra?: ReactNode;
}) {
  const shift = (n: number) => onChange(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <div className="flex items-center gap-1">
      <h3 className={cn('flex-1 font-semibold text-ink', size === 'sm' ? 'pl-1.5 text-sm' : 'font-display text-xl')}>
        {monthTitle.format(month)}
      </h3>
      {extra}
      <IconButton label="Previous month" size="sm" onClick={() => shift(-1)}>
        <ChevronLeft />
      </IconButton>
      <IconButton label="Next month" size="sm" onClick={() => shift(1)}>
        <ChevronRight />
      </IconButton>
    </div>
  );
}

/** Compact month for picking a date */
export function MiniCalendar({
  value,
  onSelect,
  marked = [],
}: {
  value?: string;
  onSelect: (iso: string) => void;
  /** Days that already have something scheduled — shown with a dot */
  marked?: string[];
}) {
  const today = new Date();
  const [month, setMonth] = useState(() => (value ? dueDate(value) : today));
  const selected = value ? dueDate(value) : null;
  return (
    <div className="w-[264px]">
      <MonthHeader month={month} onChange={setMonth} size="sm" />
      <div className="mt-1 grid grid-cols-7 text-center text-2xs font-medium text-ink-3">
        {weekdays.map((d) => (
          <span key={d} className="py-1">
            {d[0]}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {monthDays(month).map((d) => {
          const out = d.getMonth() !== month.getMonth();
          const isToday = sameDay(d, today);
          const isSel = selected && sameDay(d, selected);
          const past = d < addDays(today, 0) && !isToday;
          return (
            <button
              key={d.toISOString()}
              onClick={() => onSelect(isoDay(d))}
              className={cn(
                'relative flex h-8 items-center justify-center rounded-lg text-[13px] tabular-nums transition-colors',
                isSel ? 'bg-accent font-semibold text-accent-ink' : 'hover:bg-surface-2',
                !isSel && isToday && 'font-semibold text-accent',
                !isSel && !isToday && (out || past ? 'text-ink-3/60' : 'text-ink')
              )}
            >
              {d.getDate()}
              {marked.includes(isoDay(d)) && !isSel && (
                <span className="absolute bottom-1 size-1 rounded-full bg-accent/70" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Quick deadline options */
function quickDates(now = new Date()) {
  const toSaturday = (6 - now.getDay() + 7) % 7 || 7;
  const toMonday = (8 - now.getDay()) % 7 || 7;
  return [
    { label: 'Today', date: now },
    { label: 'Tomorrow', date: addDays(now, 1) },
    { label: 'This weekend', date: addDays(now, toSaturday) },
    { label: 'Next week', date: addDays(now, toMonday) },
  ];
}

const dayHint = new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short' });

/** Deadline chip: shows the date (red when overdue); click — quick options and a calendar */
export function DuePicker({
  value,
  onChange,
  align = 'left',
  side = 'bottom',
  marked,
  placeholder = 'Deadline',
  size = 'md',
  defaultOpen,
}: {
  value?: string;
  onChange: (iso: string | undefined) => void;
  align?: 'left' | 'right';
  side?: 'top' | 'bottom';
  marked?: string[];
  placeholder?: string;
  /** sm — a compact chip for dense rows (to-do list on a phone) */
  size?: 'sm' | 'md';
  defaultOpen?: boolean;
}) {
  const tone = value ? dueTone(value) : null;
  return (
    <Popover
      align={align}
      side={side}
      defaultOpen={defaultOpen}
      trigger={({ toggle }) => (
        <button
          onClick={toggle}
          className={cn(
            'inline-flex shrink-0 items-center whitespace-nowrap rounded-full border font-medium transition-colors',
            size === 'sm' ? 'h-6 gap-1 px-2 text-xs [&_svg]:size-3' : 'h-8 gap-1.5 px-3 text-[13px] [&_svg]:size-3.5',
            !value && 'border-dashed border-line-strong text-ink-3 hover:border-accent hover:text-accent',
            tone === 'overdue' && 'border-danger/30 bg-danger-soft text-danger',
            tone === 'soon' && 'border-kind-note/30 bg-kind-note-soft text-kind-note',
            tone === 'later' && 'border-line bg-surface text-ink'
          )}
        >
          <CalendarClock />
          {value ? formatDue(value) : placeholder}
        </button>
      )}
    >
      {(close) => (
        <div>
          <div className="space-y-0.5">
            {quickDates().map((q) => (
              <button
                key={q.label}
                onClick={() => {
                  onChange(isoDay(q.date));
                  close();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-ink hover:bg-surface-2"
              >
                <CalendarDays className="size-4 text-ink-3" />
                <span className="flex-1">{q.label}</span>
                <span className="text-xs text-ink-3">{dayHint.format(q.date)}</span>
              </button>
            ))}
          </div>
          <div className="my-2 h-px bg-line" />
          <MiniCalendar
            value={value}
            marked={marked}
            onSelect={(iso) => {
              onChange(iso);
              close();
            }}
          />
          {value && (
            <>
              <div className="my-2 h-px bg-line" />
              <button
                onClick={() => {
                  onChange(undefined);
                  close();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-danger hover:bg-danger-soft"
              >
                <X className="size-4" />
                Remove deadline
              </button>
            </>
          )}
        </div>
      )}
    </Popover>
  );
}
