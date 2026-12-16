'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, CalendarX2, ChevronDown, ListTodo, PartyPopper, Users } from 'lucide-react';
import type { Contact, Memory, TodoVerb } from '../types';
import { cn } from '../lib/cn';
import { daysFromToday, formatPrice, isoDay, sameDay } from '../lib/format';
import { AppFrame, type AppData } from '../layout/AppFrame';
import { useAppActions, useMemorySave, useNav } from '../layout/AppActions';
import { Page, PageHeader, type NavKey } from '../layout/AppShell';
import { KindIcon } from '../memory/kind';
import { TodoCheck, TodoLabel, todoMeta } from '../memory/todo';
import { Avatar, Chip, EmptyState, Segmented } from '../primitives/Display';
import { Button } from '../primitives/Button';
import { Menu, MenuItem, MenuSeparator } from '../primitives/Overlay';
import { DuePicker, MonthHeader, monthDays } from '../features/Calendar';
import { ForLabel, contactsByIds } from '../features/Contacts';

export interface TodoScreenProps {
  data: AppData;
  /** Memories that have a to-do: every open one and the latest finished ones (stories: all of them) */
  items: Memory[];
  /** All finished to-dos (the app loads only the latest of them) */
  doneTotal?: number;
  initialView?: 'list' | 'calendar';
  initialVerb?: TodoVerb | 'all';
  initialPerson?: string;
  initialShowDone?: boolean;
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
}

type State = Record<string, { done: boolean; due?: string }>;

const dayTitle = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

export function TodoScreen(props: TodoScreenProps) {
  return (
    <AppFrame data={props.data} active="todo" mobileTitle="To-do" onNavigate={props.onNavigate} onOpenMemory={props.onOpenMemory}>
      <TodoContent {...props} />
    </AppFrame>
  );
}

function TodoContent({
  data,
  items,
  doneTotal,
  initialView = 'list',
  initialVerb = 'all',
  initialPerson,
  initialShowDone = false,
  onOpenMemory,
}: TodoScreenProps) {
  const nav = useNav({ onOpenMemory });
  const { todos: loader } = useAppActions();
  const save = useMemorySave();
  const contacts = data.contacts ?? [];
  const [view, setView] = useState(initialView);
  const [verb, setVerb] = useState<TodoVerb | 'all'>(initialVerb);
  const [person, setPerson] = useState<string | null>(initialPerson ?? null);
  const [showDone, setShowDone] = useState(initialShowDone);
  // Local changes on top of the server's data: they show at once and stay correct after the refresh
  const [state, setState] = useState<State>({});
  // Calendar months reach finished to-dos older than the ones the list has
  const [months, setMonths] = useState<Record<string, Memory>>({});

  const row = (m: Memory) => ({ ...m, todo: { ...m.todo!, ...state[m.id] } });
  const change = (m: Memory, patch: Partial<State[string]>) => {
    const todo = { ...m.todo!, ...patch };
    setState((s) => ({ ...s, [m.id]: { done: todo.done, due: todo.due } }));
    save((a) => a.update(m.id, { todo: { verb: todo.verb, done: todo.done, due: todo.due } }));
  };
  const loadMonth = useCallback(
    (from: string, to: string) => {
      loader
        ?.calendar(from, to)
        .then((list) => setMonths((x) => ({ ...x, ...Object.fromEntries(list.map((m) => [m.id, m])) })))
        .catch(() => undefined);
    },
    [loader]
  );

  const matches = (m: Memory) => (verb === 'all' || m.todo!.verb === verb) && (!person || !!m.forContactIds?.includes(person));
  const all = items.map(row);
  const verbs = (Object.keys(todoMeta) as TodoVerb[]).filter((v) => all.some((m) => m.todo.verb === v));
  const recipients = contacts.filter((c) => all.some((m) => m.forContactIds?.includes(c.id)));
  const visible = all.filter(matches);
  const open = visible.filter((m) => !m.todo.done);
  const done = visible.filter((m) => m.todo.done);
  // Unfiltered, the server knows how many are finished; the local toggles since the last load adjust it
  const loadedDone = all.filter((m) => m.todo.done).length;
  const doneCount =
    verb === 'all' && !person && doneTotal !== undefined
      ? doneTotal + loadedDone - items.filter((m) => m.todo?.done).length
      : done.length;
  const overdue = open.filter((m) => m.todo.due && daysFromToday(m.todo.due) < 0).length;
  const activePerson = contacts.find((c) => c.id === person);
  // The calendar: the list's to-dos and the ones its months brought in
  const inCalendar = [...visible, ...Object.values(months).filter((m) => !items.some((x) => x.id === m.id)).map(row).filter(matches)];

  const rowProps = {
    contacts,
    collections: data.collections,
    onToggle: (m: Memory) => change(m, { done: !m.todo!.done }),
    onDue: (m: Memory, due?: string) => change(m, { due }),
    onOpen: (m: Memory) => nav.openMemory(m.id),
    marked: open.filter((m) => m.todo.due).map((m) => m.todo.due!.slice(0, 10)),
  };

  if (!items.length) {
    return (
      <Page>
        <EmptyState
          icon={<ListTodo />}
          title="Nothing to do yet"
          description="Turn any memory into a to-do: a movie to watch, a book to read, a gift to buy. Add a deadline and it shows up in the calendar."
        />
      </Page>
    );
  }

  return (
    <Page wide>
      <div className="hidden lg:block">
        <PageHeader
          title="To-do"
          subtitle={
            <>
              {open.length} open
              {overdue > 0 && <span className="text-danger"> · {overdue} overdue</span>}
              {doneCount > 0 && <> · {doneCount} done</>}
            </>
          }
          actions={
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: 'List', icon: <ListTodo /> },
                { value: 'calendar', label: 'Calendar', icon: <CalendarDays /> },
              ]}
            />
          }
        />
      </div>
      <div className="flex items-center justify-between gap-3 lg:hidden">
        <p className="text-sm text-ink-3">
          {open.length} open{overdue > 0 && <span className="text-danger"> · {overdue} overdue</span>}
        </p>
        <Segmented
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'list', icon: <ListTodo />, title: 'List' },
            { value: 'calendar', icon: <CalendarDays />, title: 'Calendar' },
          ]}
        />
      </div>

      {/* Filters */}
      <div className="-mx-4 mb-5 mt-5 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0 lg:mt-7">
        <Chip selected={verb === 'all'} onClick={() => setVerb('all')} count={all.filter((m) => !m.todo.done).length}>
          All
        </Chip>
        {verbs.map((v) => {
          const Icon = todoMeta[v].icon;
          return (
            <Chip
              key={v}
              selected={verb === v}
              onClick={() => setVerb(v)}
              icon={<Icon />}
              count={all.filter((m) => m.todo.verb === v && !m.todo.done).length}
            >
              {todoMeta[v].todo}
            </Chip>
          );
        })}
        {recipients.length > 0 && (
          <>
            <span className="mx-1 h-5 w-px shrink-0 bg-line" />
            <Menu
              align="left"
              trigger={({ toggle }) => (
                <Chip onClick={toggle} selected={!!person} icon={activePerson ? undefined : <Users />}>
                  {activePerson ? (
                    <>
                      <Avatar name={activePerson.name} src={activePerson.avatar} size={18} />
                      For {activePerson.name.split(' ')[0]}
                    </>
                  ) : (
                    'For anyone'
                  )}
                  <ChevronDown className="size-3.5" />
                </Chip>
              )}
            >
              <MenuItem icon={<Users />} onClick={() => setPerson(null)}>
                For anyone
              </MenuItem>
              <MenuSeparator />
              {recipients.map((c) => (
                <MenuItem key={c.id} icon={<Avatar name={c.name} src={c.avatar} size={20} />} onClick={() => setPerson(c.id)}>
                  {c.name}
                </MenuItem>
              ))}
            </Menu>
          </>
        )}
      </div>

      {view === 'list' ? (
        <TodoList open={open} done={done} doneCount={doneCount} showDone={showDone} onShowDone={setShowDone} row={rowProps} />
      ) : (
        <TodoCalendar items={inCalendar} row={rowProps} onMonth={loadMonth} />
      )}
    </Page>
  );
}

/* ================= Rows ================= */

interface RowProps {
  contacts: Contact[];
  collections: AppData['collections'];
  onToggle: (m: Memory) => void;
  onDue: (m: Memory, due?: string) => void;
  onOpen: (m: Memory) => void;
  /** Days with something planned — dots in the date picker */
  marked: string[];
}

function TodoRow({ m, row, compact }: { m: Memory; row: RowProps; compact?: boolean }) {
  const todo = m.todo!;
  const people = contactsByIds(row.contacts, m.forContactIds);
  const cols = row.collections.filter((c) => m.collectionIds.includes(c.id));
  return (
    <div
      onClick={() => row.onOpen(m)}
      className={cn(
        'group flex cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-2.5 transition-colors hover:bg-surface sm:px-3 sm:hover:shadow-card',
        todo.done && 'opacity-70'
      )}
    >
      <TodoCheck verb={todo.verb} done={todo.done} size="lg" onToggle={() => row.onToggle(m)} />
      {m.image ? (
        <img src={m.image} alt="" className="size-11 shrink-0 rounded-xl object-cover" />
      ) : (
        <KindIcon kind={m.kind} size="lg" />
      )}
      <div className="min-w-0 flex-1">
        <div className={cn('text-[15px] font-medium leading-snug text-ink max-sm:line-clamp-2 sm:truncate', todo.done && 'text-ink-3 line-through decoration-ink-3/50')}>
          {m.title}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-x-2 gap-y-1 text-xs text-ink-3 max-sm:flex-wrap">
          {/* On a phone the deadline sits under the title so the title keeps its width */}
          {!todo.done && (
            <span onClick={(e) => e.stopPropagation()} className="sm:hidden">
              <DuePicker
                value={todo.due}
                onChange={(due) => row.onDue(m, due)}
                marked={row.marked}
                placeholder={compact ? 'Plan' : 'Deadline'}
                size="sm"
              />
            </span>
          )}
          <TodoLabel verb={todo.verb} done={todo.done} className={cn(!todo.done && 'text-ink-2')} />
          {m.product?.price !== undefined && (
            <span className="font-medium tabular-nums text-ink-2">{formatPrice(m.product.price, m.product.currency)}</span>
          )}
          {!compact &&
            cols.slice(0, 1).map((c) => (
              <span key={c.id} className="truncate max-sm:hidden">
                {c.emoji} {c.name}
              </span>
            ))}
          {people.length > 0 && <ForLabel people={people} />}
        </div>
      </div>
      {!todo.done && (
        <span onClick={(e) => e.stopPropagation()} className="shrink-0 max-sm:hidden">
          <DuePicker
            value={todo.due}
            onChange={(due) => row.onDue(m, due)}
            align="right"
            marked={row.marked}
            placeholder={compact ? 'Plan' : 'Deadline'}
          />
        </span>
      )}
    </div>
  );
}

function Group({ title, count, tone, children }: { title: string; count: number; tone?: 'danger'; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 flex items-center gap-2 px-3 text-[13px] font-semibold">
        <span className={tone === 'danger' ? 'text-danger' : 'text-ink'}>{title}</span>
        <span className="text-ink-3">{count}</span>
      </h3>
      <div className="-mx-1">{children}</div>
    </section>
  );
}

/* ================= List ================= */

function TodoList({
  open,
  done,
  doneCount,
  showDone,
  onShowDone,
  row,
}: {
  open: Memory[];
  /** The latest finished ones; `doneCount` — all of them */
  done: Memory[];
  doneCount: number;
  showDone: boolean;
  onShowDone: (v: boolean) => void;
  row: RowProps;
}) {
  const due = (m: Memory) => (m.todo?.due ? daysFromToday(m.todo.due) : null);
  const byDue = (a: Memory, b: Memory) => (due(a) ?? 0) - (due(b) ?? 0);
  const groups: { title: string; items: Memory[]; tone?: 'danger' }[] = [
    { title: 'Overdue', items: open.filter((m) => (due(m) ?? 1) < 0).sort(byDue), tone: 'danger' },
    { title: 'Today', items: open.filter((m) => due(m) === 0) },
    { title: 'Tomorrow', items: open.filter((m) => due(m) === 1) },
    { title: 'Next 7 days', items: open.filter((m) => (due(m) ?? 0) > 1 && (due(m) ?? 0) <= 7).sort(byDue) },
    { title: 'Later', items: open.filter((m) => (due(m) ?? 0) > 7).sort(byDue) },
    { title: 'No deadline', items: open.filter((m) => due(m) === null) },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      {open.length === 0 && (
        <EmptyState icon={<PartyPopper />} title="All done!" description="Nothing left here. New to-dos appear when you mark a memory." />
      )}
      {groups
        .filter((g) => g.items.length)
        .map((g) => (
          <Group key={g.title} title={g.title} count={g.items.length} tone={g.tone}>
            {g.items.map((m) => (
              <TodoRow key={m.id} m={m} row={row} />
            ))}
          </Group>
        ))}
      {done.length > 0 && (
        <section className="border-t border-line pt-5">
          <button
            onClick={() => onShowDone(!showDone)}
            className="mb-1 inline-flex items-center gap-1.5 px-3 text-[13px] font-semibold text-ink-2 hover:text-ink"
          >
            <ChevronDown className={cn('size-4 transition-transform', !showDone && '-rotate-90')} />
            Done · {doneCount}
          </button>
          {showDone && (
            <div className="-mx-1">
              {done.map((m) => (
                <TodoRow key={m.id} m={m} row={row} />
              ))}
              {doneCount > done.length && (
                <p className="px-3 pt-2 text-xs text-ink-3">The latest {done.length} are shown; older ones stay on their memories and in the calendar.</p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ================= Calendar ================= */

function TodoCalendar({
  items,
  row,
  onMonth,
}: {
  items: Memory[];
  row: RowProps;
  /** The shown days changed: load their to-dos (first and last day of the 6-week grid) */
  onMonth?: (from: string, to: string) => void;
}) {
  const today = new Date();
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(today);
  const monthKey = isoDay(month);
  useEffect(() => {
    const days = monthDays(month);
    onMonth?.(isoDay(days[0]), isoDay(days[days.length - 1]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthKey, onMonth]);

  const byDay = useMemo(() => {
    const map = new Map<string, Memory[]>();
    for (const m of items) {
      if (!m.todo?.due) continue;
      const k = m.todo.due.slice(0, 10);
      map.set(k, [...(map.get(k) ?? []), m]);
    }
    return map;
  }, [items]);

  const dayItems = byDay.get(isoDay(selected)) ?? [];
  const unscheduled = items.filter((m) => !m.todo?.due && !m.todo?.done);

  return (
    <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
      <div className="min-w-0 flex-1">
        <MonthHeader
          month={month}
          onChange={setMonth}
          extra={
            <Button
              size="sm"
              variant="outline"
              className="mr-1"
              onClick={() => {
                setMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                setSelected(today);
              }}
            >
              Today
            </Button>
          }
        />
        <div className="mt-3 grid grid-cols-7 text-center text-2xs font-semibold uppercase tracking-wider text-ink-3">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <span key={d} className="pb-2">
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-card">
          {monthDays(month).map((d) => {
            const list = byDay.get(isoDay(d)) ?? [];
            const out = d.getMonth() !== month.getMonth();
            const isToday = sameDay(d, today);
            const isSel = sameDay(d, selected);
            return (
              <button
                key={d.toISOString()}
                onClick={() => setSelected(d)}
                className={cn(
                  'flex min-h-[64px] flex-col gap-1 p-1.5 text-left transition-colors sm:min-h-[112px]',
                  out ? 'bg-surface-2/60' : 'bg-surface',
                  isSel ? 'ring-2 ring-inset ring-accent' : 'hover:bg-surface-2'
                )}
              >
                <span
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                    isToday ? 'bg-accent text-accent-ink' : out ? 'text-ink-3/60' : 'text-ink-2'
                  )}
                >
                  {d.getDate()}
                </span>
                {/* Desktop: titles; mobile: dots */}
                <span className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                  {list.slice(0, 3).map((m) => {
                    const Icon = todoMeta[m.todo!.verb].icon;
                    const late = !m.todo!.done && daysFromToday(m.todo!.due!) < 0;
                    return (
                      <span
                        key={m.id}
                        className={cn(
                          'flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs font-medium [&_svg]:size-3 [&_svg]:shrink-0',
                          m.todo!.done
                            ? 'bg-surface-2 text-ink-3 line-through'
                            : late
                              ? 'bg-danger-soft text-danger'
                              : 'bg-accent-soft text-accent'
                        )}
                      >
                        <Icon />
                        <span className="truncate">{m.title}</span>
                      </span>
                    );
                  })}
                  {list.length > 3 && <span className="px-1.5 text-2xs text-ink-3">+{list.length - 3} more</span>}
                </span>
                {list.length > 0 && (
                  <span className="flex flex-wrap gap-0.5 px-1 sm:hidden">
                    {list.slice(0, 4).map((m) => (
                      <span
                        key={m.id}
                        className={cn('size-1.5 rounded-full', m.todo!.done ? 'bg-ink-3/40' : 'bg-accent')}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <aside className="w-full shrink-0 space-y-6 xl:w-[380px]">
        <section className="rounded-2xl border border-line bg-surface p-3 shadow-card">
          <h3 className="px-2 pb-1 pt-1 font-display text-lg font-semibold text-ink">
            {sameDay(selected, today) ? 'Today' : dayTitle.format(selected)}
          </h3>
          {dayItems.length ? (
            dayItems.map((m) => <TodoRow key={m.id} m={m} row={row} compact />)
          ) : (
            <p className="flex items-center gap-2 px-2 py-4 text-sm text-ink-3">
              <CalendarX2 className="size-4" />
              Nothing planned for this day
            </p>
          )}
        </section>
        {unscheduled.length > 0 && (
          <section>
            <h3 className="mb-1 px-3 text-[13px] font-semibold text-ink">
              No deadline <span className="text-ink-3">{unscheduled.length}</span>
            </h3>
            <p className="mb-2 px-3 text-xs text-ink-3">Pick a date to put it on the calendar</p>
            <div className="-mx-1">
              {unscheduled.map((m) => (
                <TodoRow key={m.id} m={m} row={row} compact />
              ))}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}
