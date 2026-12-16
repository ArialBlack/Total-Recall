const dayMs = 24 * 60 * 60 * 1000;

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const dayMonth = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
const longDate = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
const longDateNoYear = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'long' });
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long' });

/** "Today, 4:12 PM" · "Yesterday, 10:05 PM" · "Dec 8" · "Dec 10, 2025" */
export function formatRelative(iso: string, now = new Date()) {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / dayMs);
  if (diff === 0) return `Today, ${time.format(d)}`;
  if (diff === 1) return `Yesterday, ${time.format(d)}`;
  if (d.getFullYear() === now.getFullYear()) return dayMonth.format(d);
  return dayMonthYear.format(d);
}

/** "December 10, 2026" */
export function formatLong(iso: string) {
  return longDate.format(new Date(iso));
}

/** Feed group heading: "Today", "Yesterday", "Wednesday, December 3" (+ year if not current) */
export function dayGroupLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / dayMs);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const date = d.getFullYear() === now.getFullYear() ? longDateNoYear.format(d) : longDate.format(d);
  return `${weekday.format(d)}, ${date}`;
}

export function groupByDay<T extends { createdAt: string }>(items: T[]) {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    const key = startOfDay(new Date(item.createdAt));
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([, list]) => list);
}

export function domain(url?: string) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Plural form. Kept with three forms for compatibility with existing callers;
 * in English only `one` (n === 1) and `many` are used.
 */
export function plural(n: number, one: string, _few: string, many: string) {
  return n === 1 ? one : many;
}

/** pluralize(1, 'memory', 'memories') → "memory"; without `many` appends "s" */
export function pluralize(n: number, one: string, many = `${one}s`) {
  return n === 1 ? one : many;
}

/**
 * A deadline as a local date. "2026-12-20" is a calendar day of the user, not UTC midnight
 * (`new Date("2026-12-20")` would land on Dec 19 west of Greenwich); "2026-12-20T18:30" is local already.
 */
export function dueDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
}

/** Whole days from today to the date (negative = in the past) */
export function daysFromToday(iso: string, now = new Date()) {
  return Math.round((startOfDay(dueDate(iso)) - startOfDay(now)) / dayMs);
}

const shortWeekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' });

/** Deadline label: "Today" · "Tomorrow" · "Fri" · "Dec 24" · "2 days overdue" */
export function formatDue(iso: string, now = new Date()) {
  const n = daysFromToday(iso, now);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n < -1) return `${-n} days overdue`;
  const d = dueDate(iso);
  if (n < 7) return shortWeekday.format(d);
  return d.getFullYear() === now.getFullYear() ? dayMonth.format(d) : dayMonthYear.format(d);
}

export function dueTone(iso: string, now = new Date()): 'overdue' | 'soon' | 'later' {
  const n = daysFromToday(iso, now);
  return n < 0 ? 'overdue' : n <= 2 ? 'soon' : 'later';
}

/** ISO date (yyyy-mm-dd) of a local day */
export function isoDay(d: Date) {
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

export function sameDay(a: Date, b: Date) {
  return startOfDay(a) === startOfDay(b);
}

/** "$1,290" · "€45.50" */
export function formatPrice(value: number, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
}
