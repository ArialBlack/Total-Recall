'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Bookmark, BookmarkCheck, Globe, Loader2, MessageSquarePlus, Sparkles, X, FileText } from 'lucide-react';
import type { ChatEvent, ChatMessage, ChatScope, ChatSource } from '../types';
import { cn } from '../lib/cn';
import { IconButton } from '../primitives/Button';
import { useAppActions } from '../layout/AppActions';

/** A citation [n]: opens the memory, or the web page, it points to */
function Cite({ n, source, onOpenMemory }: { n: number; source?: ChatSource; onOpenMemory?: (id: string) => void }) {
  const cls =
    'mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-accent-soft px-1 align-text-top text-2xs font-semibold text-accent hover:bg-accent hover:text-accent-ink';
  if (source?.url && !source.memoryId) {
    return (
      <a href={source.url} target="_blank" rel="noopener noreferrer" className={cls} title={source.title} aria-label={`Source ${n}: ${source.title}`}>
        {n}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      title={source?.title}
      aria-label={source ? `Source ${n}: ${source.title}` : `Source ${n}`}
      onClick={() => source?.memoryId && onOpenMemory?.(source.memoryId)}
    >
      {n}
    </button>
  );
}

/** Light markdown: **bold**, `code`, citations [n]; line breaks kept */
function Rich({ text, sources, onOpenMemory }: { text: string; sources?: ChatSource[]; onOpenMemory?: (id: string) => void }) {
  const parts = text.split(/(\*\*.+?\*\*|`.+?`|\[\d{1,3}\])/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') ? (
          <strong key={i} className="font-semibold text-ink">
            {p.slice(2, -2)}
          </strong>
        ) : p.startsWith('`') ? (
          <code key={i} className="rounded bg-surface-3 px-1 py-0.5 text-[12px]">
            {p.slice(1, -1)}
          </code>
        ) : /^\[\d{1,3}\]$/.test(p) && sources ? (
          <Cite key={i} n={Number(p.slice(1, -1))} source={sources[Number(p.slice(1, -1)) - 1]} onOpenMemory={onOpenMemory} />
        ) : (
          p
        )
      )}
    </>
  );
}

/** "Save answer" → saved as an "AI answer" memory: question, answer, sources */
export function SaveAnswerButton({
  saved,
  saving,
  onClick,
  onOpen,
}: {
  saved: boolean;
  /** The save is on its way */
  saving?: boolean;
  onClick: () => void;
  /** After saving: open the saved memory */
  onOpen?: () => void;
}) {
  return saved ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
      <BookmarkCheck className="size-3.5" />
      Saved to AI answers
      {onOpen && (
        <button onClick={onOpen} className="ml-1 text-accent hover:underline">
          Open
        </button>
      )}
    </span>
  ) : (
    <button
      onClick={onClick}
      disabled={saving}
      className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-medium text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-60"
    >
      {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Bookmark className="size-3.5" />}
      {saving ? 'Saving…' : 'Save answer'}
    </button>
  );
}

export function ChatBubble({
  message,
  onOpenMemory,
  hideAvatar,
  hideSources,
  actions,
}: {
  message: ChatMessage;
  onOpenMemory?: (id: string) => void;
  /** Hide the AI icon on the left (when the answer is embedded in a card) */
  hideAvatar?: boolean;
  /** No source chips under it (citations still link) */
  hideSources?: boolean;
  /** Actions under an assistant message (e.g. "Save answer") */
  actions?: ReactNode;
}) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-3.5 py-2.5 text-sm leading-6 text-canvas">
          {message.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-2.5">
      <span
        className={cn(
          'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent',
          hideAvatar && 'hidden'
        )}
      >
        <Sparkles className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        {message.pending ? (
          <div className="flex h-9 items-center gap-1">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1.5 animate-bounce rounded-full bg-ink-3"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            ))}
          </div>
        ) : (
          <div className="whitespace-pre-line text-sm leading-6 text-ink-2">
            <Rich text={message.content} sources={message.sources} onOpenMemory={onOpenMemory} />
          </div>
        )}
        {message.searching && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-3" role="status">
            <Loader2 className="size-3 animate-spin" />
            Searching the web for “{message.searching}”…
          </div>
        )}
        {!hideSources && message.sources && message.sources.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Sources">
            {message.sources.map((s, i) => {
              const inner = (
                <>
                  <span className="flex size-4 items-center justify-center rounded bg-surface-2 text-2xs font-semibold text-ink-3">
                    {i + 1}
                  </span>
                  {s.memoryId ? <FileText className="size-3 text-accent" /> : <Globe className="size-3 text-kind-link" />}
                  <span className="truncate">{s.title}</span>
                </>
              );
              const cls =
                'inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink-2 transition-colors hover:border-line-strong hover:text-ink';
              return s.url && !s.memoryId ? (
                <a key={i} href={s.url} target="_blank" rel="noopener noreferrer" className={cls}>
                  {inner}
                </a>
              ) : (
                <button key={i} onClick={() => s.memoryId && onOpenMemory?.(s.memoryId)} className={cls}>
                  {inner}
                </button>
              );
            })}
          </div>
        )}
        {actions && !message.pending && <div className="mt-2 -ml-1.5">{actions}</div>}
      </div>
    </div>
  );
}

export function ChatComposer({
  onSend,
  placeholder = 'Ask anything…',
  autoFocus,
  busy,
}: {
  onSend: (text: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** An answer is coming: typing is fine, sending waits */
  busy?: boolean;
}) {
  const [value, setValue] = useState('');
  const send = () => {
    if (!value.trim() || busy) return;
    onSend(value.trim());
    setValue('');
  };
  return (
    <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-1.5 pl-3.5 shadow-card focus-within:border-accent/50 focus-within:ring-4 focus-within:ring-accent/10">
      <textarea
        rows={1}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        placeholder={placeholder}
        aria-label="Your question"
        className="max-h-32 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-sm leading-6 text-ink placeholder:text-ink-3 focus:outline-none"
      />
      <button
        onClick={send}
        disabled={!value.trim() || busy}
        aria-label="Send"
        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink transition-all hover:bg-accent-strong disabled:bg-surface-2 disabled:text-ink-3"
      >
        <ArrowUp className="size-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}

/**
 * AI chat. Used in two places:
 * — "Ask about this memory" (context: one memory, plus web search)
 * — "Ask your memory" (context: the whole archive or a collection)
 */
export function ChatPanel({
  title,
  context,
  messages: initial,
  suggestions = [],
  onClose,
  onOpenMemory,
  emptyIcon,
  className,
  canSave,
  savedAnswerId,
  scope,
  conversationId: openConversation,
}: {
  title: string;
  context?: ReactNode;
  messages: ChatMessage[];
  suggestions?: string[];
  onClose?: () => void;
  onOpenMemory?: (id: string) => void;
  emptyIcon?: ReactNode;
  className?: string;
  /** Answers can be saved as "AI answer" memories (chat over the whole archive / a collection) */
  canSave?: boolean;
  /** Memory opened by "Open" after saving (the app gets it from the save response) */
  savedAnswerId?: string;
  /** What the chat is about: with the app's chat actions, the conversation is real (Storybook: a demo) */
  scope?: ChatScope;
  /** The global chat: open this conversation instead of the latest one */
  conversationId?: string;
}) {
  const { chat, reportError } = useAppActions();
  const live = chat && scope ? chat : null;
  const [messages, setMessages] = useState(initial);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The conversation came from the server: until then a question would be lost under it */
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  /** The answer being saved */
  const [saving, setSaving] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const scopeKey = scope ? `${scope.scope}:${scope.memoryId ?? scope.collectionId ?? ''}:${openConversation ?? ''}` : '';

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  // The conversation from the server; an answer still streaming stops when the panel closes
  useEffect(() => {
    if (!live || !scope) return;
    let stale = false;
    setLoaded(false);
    live
      .thread({ ...scope, conversationId: openConversation })
      .then((t) => {
        if (stale) return;
        setConversationId(t.conversationId);
        setMessages(t.messages);
      })
      .catch(() => undefined)
      .finally(() => !stale && setLoaded(true));
    return () => {
      stale = true;
      abort.current?.abort();
    };
    // The scope is identified by its key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, scopeKey]);

  const newChat = () => {
    abort.current?.abort();
    setBusy(false);
    setConversationId(null);
    setMessages([]);
  };

  const ask = async (text: string) => {
    if (!live || !scope || busy || !loaded) return;
    const tmp = `tmp-${Date.now()}`;
    const answerId = `${tmp}-a`;
    const patch = (fn: (m: ChatMessage) => ChatMessage) => setMessages((all) => all.map((m) => (m.id === answerId ? fn(m) : m)));
    setMessages((m) => [...m, { id: tmp, role: 'user', content: text }, { id: answerId, role: 'assistant', content: '', pending: true }]);
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const onEvent = (e: ChatEvent) => {
      if (e.type === 'meta') setConversationId(e.conversationId);
      else if (e.type === 'delta') patch((m) => ({ ...m, pending: false, content: m.content + e.text }));
      else if (e.type === 'searching') patch((m) => ({ ...m, searching: e.query }));
      else if (e.type === 'web') patch((m) => ({ ...m, searching: undefined }));
      else if (e.type === 'done') setMessages((all) => all.map((m) => (m.id === answerId ? e.message : m)));
      else if (e.type === 'error') patch((m) => ({ ...m, pending: false, searching: undefined, content: e.error, sources: undefined }));
    };
    try {
      await live.send(
        { ...scope, message: text, conversationId: scope.scope === 'global' ? (conversationId ?? undefined) : undefined },
        onEvent,
        controller.signal,
      );
    } catch (e) {
      if (!controller.signal.aborted) {
        patch((m) => ({ ...m, pending: false, content: e instanceof Error ? e.message : 'Couldn’t ask — try again' }));
      }
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setBusy(false);
      }
    }
  };

  const saveAnswer = async (messageId: string) => {
    if (!live || saving) return;
    setSaving(messageId);
    try {
      const { id } = await live.saveAnswer(messageId);
      setMessages((all) => all.map((m) => (m.id === messageId ? { ...m, savedAnswerId: id } : m)));
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Couldn’t save the answer');
    } finally {
      setSaving(null);
    }
  };

  const send = (text: string) => {
    if (live) return void ask(text);
    const id = String(Date.now());
    setMessages((m) => [...m, { id, role: 'user', content: text }, { id: id + 'a', role: 'assistant', content: '', pending: true }]);
    setTimeout(() => {
      setMessages((m) =>
        m.map((x) =>
          x.id === id + 'a'
            ? {
                ...x,
                pending: false,
                content: 'This is a demo reply in Storybook. In the app, Claude answers here using your memories and web search.',
              }
            : x
        )
      );
    }, 1400);
  };

  return (
    <section aria-label={title} className={cn('flex h-full flex-col bg-surface', className)}>
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-kind-image text-white">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-ink">{title}</div>
          {context && <div className="truncate text-xs text-ink-3">{context}</div>}
        </div>
        {live && scope?.scope === 'global' && messages.length > 0 && (
          <IconButton label="New chat" size="sm" onClick={newChat}>
            <MessageSquarePlus />
          </IconButton>
        )}
        {onClose && (
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X />
          </IconButton>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5">
        {messages.length === 0 && (
          <div className="flex flex-col items-center px-4 pt-8 text-center">
            <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              {emptyIcon ?? <Sparkles className="size-5" />}
            </div>
            <p className="text-sm text-ink-3">Ask anything — I’ll answer from your memories and search the web if needed.</p>
          </div>
        )}
        {messages.map((m) => (
          <ChatBubble
            key={m.id}
            message={m}
            onOpenMemory={onOpenMemory}
            actions={
              // A live answer can be saved once it is on the server (a failed one never is)
              canSave && m.role === 'assistant' && !(live && m.id.startsWith('tmp-')) ? (
                live ? (
                  <SaveAnswerButton
                    saved={!!m.savedAnswerId}
                    saving={saving === m.id}
                    onClick={() => void saveAnswer(m.id)}
                    onOpen={m.savedAnswerId ? () => onOpenMemory?.(m.savedAnswerId!) : undefined}
                  />
                ) : (
                  <SaveAnswerButton
                    saved={saved.includes(m.id)}
                    onClick={() => setSaved((s) => [...s, m.id])}
                    onOpen={savedAnswerId ? () => onOpenMemory?.(savedAnswerId) : undefined}
                  />
                )
              ) : undefined
            }
          />
        ))}
        <div ref={endRef} />
      </div>

      <div className="space-y-2.5 border-t border-line p-3 pb-safe">
        {suggestions.length > 0 && (
          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 scrollbar-none">
            {suggestions.map((s) => (
              <button
                key={s}
                onClick={() => send(s)}
                className="shrink-0 rounded-full border border-line px-3 py-1.5 text-xs text-ink-2 transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <ChatComposer onSend={send} busy={busy || (!!live && !loaded)} />
      </div>
    </section>
  );
}
