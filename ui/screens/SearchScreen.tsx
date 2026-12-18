'use client';

import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarRange,
  ChevronDown,
  Clock,
  FolderHeart,
  Globe,
  LayoutGrid,
  List,
  Search,
  SearchX,
  Sparkles,
  X,
  Lightbulb,
} from 'lucide-react';
import type { ChatMessage, Memory, MemoryKind, SearchQuery, SearchResults, TagStat } from '../types';
import { AppFrame, useFrame, type AppData } from '../layout/AppFrame';
import { useAppActions, useNav } from '../layout/AppActions';
import { Page } from '../layout/AppShell';
import type { NavKey } from '../layout/AppShell';
import { Chip, EmptyState, Segmented, SectionTitle, Skeleton, Tag } from '../primitives/Display';
import { Button, IconButton } from '../primitives/Button';
import { Menu, MenuItem } from '../primitives/Overlay';
import { Highlight, MemoryCard, cardText } from '../memory/MemoryCard';
import { KindIcon, kindMeta } from '../memory/kind';
import { ChatBubble, SaveAnswerButton } from '../features/ChatPanel';
import { domain, formatRelative, plural } from '../lib/format';
import { cn } from '../lib/cn';
import { isQuestion } from '../lib/question';

export interface SearchScreenProps {
  data: AppData;
  query?: string;
  results?: Memory[];
  answer?: ChatMessage;
  /** What AI adds beyond your memories: its own knowledge and the web */
  beyond?: ChatMessage;
  /** Memory opened by "Open" after "Save answer" (the app gets it from the save response) */
  savedAnswerId?: string;
  recentSearches?: string[];
  tags?: TagStat[];
  /** Search by meaning is on (embeddings are set up); otherwise by words only */
  byMeaning?: boolean;
  /** The AI assistant is set up: a question gets an answer from the memories */
  canAnswer?: boolean;
  loading?: boolean;
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
}

const examples = [
  'where did we eat ramen in Osaka',
  'apartment documents',
  'what I read about vector search',
  'photos with the kids in winter',
];

const periods = ['All time', 'Last 30 days', 'This year', 'Last year'];

/** Created-at range of a period, in the browser's time zone */
function periodRange(period: string, now = new Date()): { from?: string; to?: string } {
  const year = now.getFullYear();
  if (period === 'Last 30 days') return { from: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString() };
  if (period === 'This year') return { from: new Date(year, 0, 1).toISOString() };
  if (period === 'Last year') return { from: new Date(year - 1, 0, 1).toISOString(), to: new Date(year, 0, 1).toISOString() };
  return {};
}

type Found = SearchResults & { key: string; error?: string };

const normalizeQuery = (raw: string) => raw.trim().replace(/\s+/g, ' ');

const BEYOND = '**Beyond your memory**';

/** An answer's two parts: from the memories, and "Beyond your memory" (AI's own knowledge, the web) */
function answerParts(m: ChatMessage): { answer: ChatMessage; beyond?: ChatMessage } {
  const at = m.content.indexOf(BEYOND);
  if (at < 0) return { answer: m };
  return {
    answer: { ...m, content: m.content.slice(0, at).trim() },
    beyond: { ...m, id: `${m.id}-beyond`, searching: undefined, content: m.content.slice(at + BEYOND.length).trim() },
  };
}

interface LiveAnswer {
  q: string;
  message: ChatMessage;
  conversationId?: string;
  /** The answer is complete and saved on the server (can be saved as a memory, continued in the chat) */
  done?: boolean;
  /** Not accepted (no AI on the server, the limit): the results alone */
  failed?: boolean;
  /** The request this state belongs to: a repeated one starts over */
  run?: object;
}

const pendingAnswer = (q: string, run?: object): LiveAnswer => ({
  q,
  run,
  message: { id: 'answer', role: 'assistant', content: '', pending: true },
});

/**
 * "Answer from your memory" for a search that reads as a question: streamed from the chat, next to
 * the results (they don't wait for it). Not set up, over the limit, or not a question — no answer.
 */
function useSearchAnswer(q: string, enabled: boolean) {
  const { chat } = useAppActions();
  const ask = enabled && !!chat && isQuestion(q);
  const [state, setState] = useState<LiveAnswer | null>(null);

  useEffect(() => {
    if (!ask || !chat) return;
    const controller = new AbortController();
    const run = {};
    const update = (fn: (s: LiveAnswer) => LiveAnswer) => setState((s) => fn(s?.run === run ? s : pendingAnswer(q, run)));
    const patch = (fn: (m: ChatMessage) => ChatMessage) => update((s) => ({ ...s, message: fn(s.message) }));
    chat
      .send(
        { scope: 'global', message: q, fromSearch: true },
        (e) => {
          if (e.type === 'meta') update((s) => ({ ...s, conversationId: e.conversationId }));
          else if (e.type === 'delta') patch((m) => ({ ...m, pending: false, content: m.content + e.text }));
          else if (e.type === 'searching') patch((m) => ({ ...m, searching: e.query }));
          else if (e.type === 'web') patch((m) => ({ ...m, searching: undefined }));
          else if (e.type === 'done') update((s) => ({ ...s, message: e.message, done: true }));
          else if (e.type === 'error') patch((m) => ({ ...m, pending: false, searching: undefined, sources: undefined, content: e.error }));
        },
        controller.signal,
      )
      // Not accepted (no AI on the server, the limit): the results alone
      .catch(() => !controller.signal.aborted && update((s) => ({ ...s, failed: true })));
    return () => controller.abort();
  }, [ask, chat, q]);

  if (!ask) return null;
  // Until the first event of this question arrives — "thinking"
  const current = state?.q === q ? state : pendingAnswer(q);
  if (current.failed) return null;
  return {
    ...current,
    setSaved: (id: string) => setState((s) => (s && s.q === q ? { ...s, message: { ...s.message, savedAnswerId: id } } : s)),
  };
}

/**
 * Results of the submitted search with its filters, from the server; "Show more" appends a page.
 * Without search actions (Storybook) — null, and the screen shows its `results` prop.
 */
function useSearchResults(submitted: string, filters: { kind: MemoryKind | 'all'; collection: string | null; period: string }) {
  const { search } = useAppActions();
  const key = submitted ? JSON.stringify([submitted, filters.kind, filters.collection, filters.period]) : '';
  const [found, setFound] = useState<Found | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const queryOf = (): SearchQuery => ({
    q: submitted,
    kind: filters.kind === 'all' ? undefined : filters.kind,
    collectionId: filters.collection ?? undefined,
    ...periodRange(filters.period),
  });

  useEffect(() => {
    if (!search || !key) return;
    let stale = false;
    search
      .run(queryOf())
      .then((r) => !stale && setFound({ ...r, key }))
      .catch(
        (e: unknown) =>
          !stale &&
          setFound({
            key,
            items: [],
            total: 0,
            mode: 'hybrid',
            match: 'all',
            nextOffset: null,
            error: e instanceof Error ? e.message : 'Search failed',
          }),
      );
    return () => {
      stale = true;
    };
    // The query is derived from `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, key]);

  if (!search) return null;
  const current = found?.key === key ? found : null;
  return {
    items: current?.items ?? [],
    total: current?.total ?? 0,
    match: current?.match ?? 'all',
    error: current?.error,
    loading: !!key && !current,
    loadingMore,
    more:
      current?.nextOffset != null
        ? async () => {
            setLoadingMore(true);
            try {
              const r = await search.run({
                ...queryOf(),
                offset: current.nextOffset!,
                mode: current.mode,
                match: current.mode === 'words' ? current.match : undefined,
              });
              setFound((f) => {
                if (f?.key !== key) return f;
                const seen = new Set(f.items.map((m) => m.id));
                return { ...f, items: [...f.items, ...r.items.filter((m) => !seen.has(m.id))], total: r.total, nextOffset: r.nextOffset };
              });
            } catch {
              // The button stays: try again
            } finally {
              setLoadingMore(false);
            }
          }
        : undefined,
  };
}

export function SearchScreen(props: SearchScreenProps) {
  return (
    <AppFrame
      data={props.data}
      active="search"
      mobileTitle="Search"
      onNavigate={props.onNavigate}
      onOpenMemory={props.onOpenMemory}
    >
      <SearchContent {...props} />
    </AppFrame>
  );
}

function ResultRow({ m, collections, onOpen }: { m: Memory; collections: AppData['collections']; onOpen?: () => void }) {
  const cols = collections.filter((c) => m.collectionIds.includes(c.id));
  return (
    <article
      onClick={onOpen}
      className="group flex cursor-pointer gap-4 rounded-2xl p-3 transition-colors hover:bg-surface sm:p-4 sm:hover:shadow-card"
    >
      {m.image ? (
        <img src={m.image} alt="" className="size-[72px] shrink-0 rounded-xl object-cover sm:size-24" />
      ) : (
        <div className="flex size-[72px] shrink-0 items-center justify-center rounded-xl bg-surface-2 sm:size-24">
          <KindIcon kind={m.kind} size="lg" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xs text-ink-3">
          <span className={cn('font-medium', kindMeta[m.kind].fg)}>{kindMeta[m.kind].label}</span>
          {m.url && (
            <>
              <span>·</span>
              <span className="truncate">{domain(m.url)}</span>
            </>
          )}
          <span>·</span>
          <span className="shrink-0">{formatRelative(m.createdAt)}</span>
        </div>
        <h3 className="mt-1 line-clamp-1 text-[15px] font-semibold text-ink group-hover:text-accent">{m.title}</h3>
        {(m.highlight || cardText(m)) && (
          <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-ink-2">
            {/* The words matched only the title: the card's usual text */}
            {m.highlight ? <Highlight text={m.highlight} /> : cardText(m)}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {cols.map((c) => (
            <span key={c.id} className="inline-flex h-6 items-center gap-1 rounded-full bg-surface-2 px-2 text-xs text-ink-2">
              {c.emoji} {c.name}
            </span>
          ))}
          {m.tags.slice(0, 3).map((t) => (
            <Tag key={t} size="sm">
              {t}
            </Tag>
          ))}
        </div>
      </div>
      {m.score !== undefined && (
        <div className="hidden w-16 shrink-0 flex-col items-end gap-1.5 pt-1 sm:flex">
          <span className="text-sm font-semibold tabular-nums text-ink">{Math.round(m.score * 100)}%</span>
          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent" style={{ width: `${m.score * 100}%` }} />
          </div>
          <span className="text-2xs text-ink-3">match</span>
        </div>
      )}
    </article>
  );
}

function SearchContent({
  data,
  query: initialQuery = '',
  results = [],
  answer,
  beyond,
  savedAnswerId,
  recentSearches = [],
  tags = [],
  byMeaning = true,
  canAnswer = false,
  loading,
  onOpenMemory,
}: SearchScreenProps) {
  const nav = useNav({ onOpenMemory });
  const frame = useFrame();
  const { search, chat, reportError } = useAppActions();
  const [query, setQuery] = useState(initialQuery);
  const pageQuery = normalizeQuery(initialQuery);
  const [submitted, setSubmitted] = useState(pageQuery);
  // The page's ?q changed (a search typed here, "Back", ⌘K): that is the search now
  const [shownPageQuery, setShownPageQuery] = useState(pageQuery);
  if (pageQuery !== shownPageQuery) {
    setShownPageQuery(pageQuery);
    setSubmitted(pageQuery);
    setQuery(initialQuery);
  }
  const [kind, setKind] = useState<MemoryKind | 'all'>('all');
  const [period, setPeriod] = useState(periods[0]);
  const [collection, setCollection] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [answerOpen, setAnswerOpen] = useState(true);
  const [saved, setSaved] = useState(false);
  const [recent, setRecent] = useState(recentSearches);

  const live = useSearchResults(submitted, { kind, collection, period });
  const liveAnswer = useSearchAnswer(submitted, canAnswer);
  const [savingAnswer, setSavingAnswer] = useState(false);
  // Storybook: the given answer
  const shown = liveAnswer ? answerParts(liveAnswer.message) : answer ? { answer, beyond } : null;
  // Storybook: the given results, filtered here
  const filtered = live
    ? live.items
    : results.filter((m) => (kind === 'all' || m.kind === kind) && (!collection || m.collectionIds.includes(collection)));
  const total = live ? live.total : filtered.length;
  const isLoading = live ? live.loading : loading;
  const activeCollection = data.collections.find((c) => c.id === collection);

  /**
   * A search the user asked for. In the app every search is a page of its own (/search?q=): the
   * address shows it and "Back" returns to the one before; the new page runs it. Storybook: here.
   */
  const run = (raw: string) => {
    const q = normalizeQuery(raw);
    setQuery(raw);
    setSubmitted(q);
    if (search && q !== pageQuery) nav.navigate('search', q || undefined);
  };

  // The search the page is for (⌘K, a link, a search typed here): a recent search
  const [listed, setListed] = useState<string>();
  if (search && pageQuery && listed !== pageQuery) {
    setListed(pageQuery);
    setRecent((r) => [pageQuery, ...r.filter((x) => x.toLowerCase() !== pageQuery.toLowerCase())].slice(0, 8));
  }
  useEffect(() => {
    if (!search || !pageQuery) return;
    search.remember(pageQuery).catch(() => undefined);
  }, [search, pageQuery]);

  return (
    <Page>
      {/* Search bar */}
      {/* Before the page is interactive the form still works: GET /search?q= */}
      <form
        action="/search"
        onSubmit={(e) => {
          e.preventDefault();
          // What the field shows: typed before the page was interactive, it isn't in `query` yet
          const typed = new FormData(e.currentTarget).get('q');
          run(typeof typed === 'string' ? typed : query);
        }}
        className="mx-auto max-w-3xl"
      >
        <div className="relative">
          <Search className="pointer-events-none absolute left-5 top-1/2 z-10 size-5 -translate-y-1/2 text-ink-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            name="q"
            aria-label="Search your memories"
            placeholder={byMeaning ? 'Describe what you remember, or type a few words…' : 'Words from a title, text, note or tag…'}
            className="h-14 w-full rounded-2xl border border-line bg-surface pl-14 pr-28 text-base text-ink shadow-card placeholder:text-ink-3 transition-colors focus:border-accent/60 focus:outline-none focus:ring-4 focus:ring-accent/10 sm:h-16 sm:text-[17px]"
          />
          <div className="absolute right-2 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1">
            {query && (
              <IconButton
                label="Clear"
                size="sm"
                onClick={() => run('')}
              >
                <X />
              </IconButton>
            )}
            <Button type="submit" size="sm" className="h-10 rounded-xl max-sm:hidden">
              Search
            </Button>
          </div>
        </div>
        <p className="mt-2.5 flex items-center justify-center gap-1.5 text-center text-xs text-ink-3">
          {byMeaning ? (
            <>
              <Sparkles className="size-3.5 text-accent" />
              By meaning and by words: “car” finds “automobile”, “running” finds “run”
            </>
          ) : (
            <>
              <Search className="size-3.5 text-accent" />
              Titles, text, notes, tags and sites — any form of a word: “running” finds “run”
            </>
          )}
        </p>
      </form>

      {!submitted ? (
        /* ===== Empty query: suggestions ===== */
        <div className="mx-auto mt-10 grid max-w-3xl gap-8 sm:grid-cols-2">
          {recent.length > 0 && (
            <section>
              <SectionTitle
                action={
                  search && (
                    <button
                      onClick={() => {
                        setRecent([]);
                        search.clear().catch(() => undefined);
                      }}
                      className="text-xs font-medium text-ink-3 hover:text-ink"
                    >
                      Clear
                    </button>
                  )
                }
              >
                Recent searches
              </SectionTitle>
              <div className="space-y-0.5">
                {recent.map((q) => (
                  <button
                    key={q}
                    onClick={() => run(q)}
                    className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                  >
                    <Clock className="size-4 text-ink-3" />
                    <span className="flex-1 truncate">{q}</span>
                    <ArrowUpRight className="size-4 text-ink-3 opacity-0 group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            </section>
          )}
          <section>
            <SectionTitle>Try asking</SectionTitle>
            <div className="space-y-2">
              {examples.map((q) => (
                <button
                  key={q}
                  onClick={() => run(q)}
                  className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left text-sm text-ink-2 shadow-card transition-all hover:border-accent/40 hover:text-ink"
                >
                  <Lightbulb className="size-4 shrink-0 text-kind-note" />
                  “{q}”
                </button>
              ))}
            </div>
          </section>
          {tags.length > 0 && (
            <section className="sm:col-span-2">
              <SectionTitle>Popular tags</SectionTitle>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((t) => (
                  <Tag key={t.name} onClick={() => run(`#${t.name}`)}>
                    {t.name}
                    <span className="ml-0.5 text-ink-3">{t.count}</span>
                  </Tag>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="mx-auto mt-6 max-w-4xl">
          {/* Filters */}
          <div className="-mx-4 mb-5 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
            <Chip selected={kind === 'all'} onClick={() => setKind('all')}>
              All
            </Chip>
            {(Object.keys(kindMeta) as MemoryKind[]).map((k) => {
              const Icon = kindMeta[k].icon;
              return (
                <Chip key={k} selected={kind === k} onClick={() => setKind(k)} icon={<Icon />}>
                  {kindMeta[k].plural}
                </Chip>
              );
            })}
            <span className="mx-1 h-5 w-px shrink-0 bg-line" />
            <Menu
              align="left"
              trigger={({ toggle }) => (
                <Chip onClick={toggle} selected={!!collection} icon={<FolderHeart />}>
                  {activeCollection ? `${activeCollection.emoji} ${activeCollection.name}` : 'Collection'}
                  <ChevronDown className="size-3.5" />
                </Chip>
              )}
            >
              <MenuItem onClick={() => setCollection(null)}>All collections</MenuItem>
              {data.collections.map((c) => (
                <MenuItem key={c.id} icon={<span className="text-sm">{c.emoji}</span>} onClick={() => setCollection(c.id)}>
                  {c.name}
                </MenuItem>
              ))}
            </Menu>
            <Menu
              align="left"
              trigger={({ toggle }) => (
                <Chip onClick={toggle} selected={period !== periods[0]} icon={<CalendarRange />}>
                  {period}
                  <ChevronDown className="size-3.5" />
                </Chip>
              )}
            >
              {periods.map((p) => (
                <MenuItem key={p} onClick={() => setPeriod(p)}>
                  {p}
                </MenuItem>
              ))}
            </Menu>
          </div>

          {isLoading ? (
            <div className="space-y-4" aria-label="Searching" aria-busy="true">
              <Skeleton className="h-36 rounded-3xl" />
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-4 p-3">
                  <Skeleton className="size-24 shrink-0 rounded-xl" />
                  <div className="flex-1 space-y-2 pt-1">
                    <Skeleton className="h-3 w-1/3" />
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : live?.error ? (
            <EmptyState
              icon={<SearchX />}
              title="Couldn’t search"
              description={live.error}
              action={
                <Button variant="outline" onClick={() => run(submitted)}>
                  Try again
                </Button>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<SearchX />}
              title="Nothing found"
              description={
                byMeaning
                  ? `Nothing close to “${submitted}”. Describe it differently or clear the filters.`
                  : `No memories match “${submitted}”. Try other words or clear the filters.`
              }
              action={
                <Button variant="outline" icon={<Sparkles className="size-4" />} onClick={() => frame.openAsk()}>
                  Ask AI
                </Button>
              }
            />
          ) : (
            <>
              {/* AI answer */}
              {shown && (
                <section
                  aria-label="Answer from your memory"
                  className="mb-6 overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-accent-soft/80 via-surface to-surface shadow-card"
                >
                  <div className="flex items-center gap-2.5 px-5 pt-4">
                    <span className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-kind-image text-white">
                      <Sparkles className="size-3.5" />
                    </span>
                    <span className="text-sm font-semibold text-ink">Answer from your memory</span>
                    <button
                      onClick={() => setAnswerOpen((o) => !o)}
                      className="ml-auto text-xs font-medium text-ink-3 hover:text-ink"
                    >
                      {answerOpen ? 'Collapse' : 'Expand'}
                    </button>
                  </div>
                  {answerOpen && (
                    <div className="px-5 pb-4 pt-3">
                      <ChatBubble message={shown.answer} onOpenMemory={nav.openMemory} hideAvatar />
                      {shown.beyond && (
                        <div className="mt-4 rounded-2xl border border-dashed border-kind-link/35 bg-surface/70 p-3.5">
                          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-kind-link">
                            <Globe className="size-3.5" />
                            Beyond your memory
                            <span className="font-normal text-ink-3">· AI knowledge and the web</span>
                          </div>
                          <ChatBubble message={shown.beyond} onOpenMemory={nav.openMemory} hideAvatar hideSources />
                        </div>
                      )}
                      {liveAnswer ? (
                        liveAnswer.done && (
                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                            <Button
                              size="sm"
                              variant="outline"
                              icon={<Sparkles className="size-3.5" />}
                              onClick={() => frame.openAsk(liveAnswer.conversationId)}
                            >
                              Continue in chat
                            </Button>
                            <SaveAnswerButton
                              saved={!!liveAnswer.message.savedAnswerId}
                              saving={savingAnswer}
                              onClick={async () => {
                                if (!chat || savingAnswer) return;
                                setSavingAnswer(true);
                                try {
                                  liveAnswer.setSaved((await chat.saveAnswer(liveAnswer.message.id)).id);
                                } catch (e) {
                                  reportError?.(e instanceof Error ? e.message : 'Couldn’t save the answer');
                                } finally {
                                  setSavingAnswer(false);
                                }
                              }}
                              onOpen={liveAnswer.message.savedAnswerId ? () => nav.openMemory(liveAnswer.message.savedAnswerId!) : undefined}
                            />
                            <span className="ml-auto text-xs text-ink-3 max-sm:hidden">AI can make mistakes — check the sources</span>
                          </div>
                        )
                      ) : (
                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                          <Button size="sm" variant="outline" icon={<Sparkles className="size-3.5" />} onClick={() => frame.openAsk()}>
                            Continue in chat
                          </Button>
                          <SaveAnswerButton saved={saved} onClick={() => setSaved(true)} onOpen={savedAnswerId ? () => nav.openMemory(savedAnswerId) : undefined} />
                          <span className="ml-auto text-xs text-ink-3 max-sm:hidden">AI can make mistakes — check the sources</span>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              <div className="mb-2 flex items-center justify-between px-1">
                <p className="text-sm text-ink-3">
                  <span className="font-semibold text-ink">{total}</span> {plural(total, 'memory', 'memories', 'memories')}
                  {live?.match === 'any' && ' · none has all the words, these have some of them'}
                </p>
                <Segmented
                  size="sm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'list', icon: <List />, title: 'List' },
                    { value: 'grid', icon: <LayoutGrid />, title: 'Grid' },
                  ]}
                />
              </div>

              {view === 'list' ? (
                <div className="-mx-3 sm:mx-0">
                  {filtered.map((m) => (
                    <ResultRow key={m.id} m={m} collections={data.collections} onOpen={() => nav.openMemory(m.id)} />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
                  {filtered.map((m) => (
                    <MemoryCard key={m.id} memory={m} collections={data.collections} showScore onOpen={() => nav.openMemory(m.id)} />
                  ))}
                </div>
              )}
              {live?.more && (
                <div className="mt-6 flex justify-center">
                  <Button variant="outline" onClick={live.more} disabled={live.loadingMore}>
                    {live.loadingMore ? 'Loading…' : 'Show more'}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Page>
  );
}
