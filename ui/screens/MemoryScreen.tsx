'use client';

import { useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bold,
  Calendar,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Quote,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  BrainCircuit,
  FileText,
  Globe,
  MessageCircle,
  Store,
  X,
} from 'lucide-react';
import type { ChatMessage, Contact, Memory, MemoryPatch, Todo, TodoVerb } from '../types';
import { cn } from '../lib/cn';
import { mergeCategories } from '../lib/categories';
import { domain, formatLong, formatPrice } from '../lib/format';
import { AppFrame, type AppData } from '../layout/AppFrame';
import type { NavKey } from '../layout/AppShell';
import { useAppActions, useMemorySave, useNav, useProcessingPoll } from '../layout/AppActions';
import { KindIcon, kindMeta, sourceMeta } from '../memory/kind';
import { MemoryCard } from '../memory/MemoryCard';
import { MemoryGallery, memoryImages } from '../memory/Gallery';
import { storeName } from '../memory/Shopping';
import { TodoCheck, suggestVerb, todoMeta, todoVerbs } from '../memory/todo';
import { Button, IconButton } from '../primitives/Button';
import { Tag } from '../primitives/Display';
import { Dialog, Drawer, Menu, MenuItem, MenuSeparator } from '../primitives/Overlay';
import { ChatPanel } from '../features/ChatPanel';
import { CollectionPicker } from '../features/CollectionPicker';
import { DuePicker } from '../features/Calendar';
import { ContactChips, ContactPicker, contactsByIds } from '../features/Contacts';

export interface MemoryScreenProps {
  data: AppData;
  memory: Memory;
  related: Memory[];
  chat?: ChatMessage[];
  initialEditing?: boolean;
  initialChatOpen?: boolean;
  /** Categories to choose from (GET /categories); the standard ones by default */
  categories?: string[];
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
  onBack?: () => void;
}

const shortSource: Record<NonNullable<Memory['source']>, string> = {
  web: 'Web',
  telegram: 'Telegram',
  extension: 'Extension',
  android: 'Android',
  upload: 'Upload',
  ai: 'AI answer',
};

const statusLabel: Record<Memory['status'], { text: string; cls: string }> = {
  ready: { text: 'Ready', cls: 'bg-success-soft text-success' },
  processing: { text: 'Processing', cls: 'bg-accent-soft text-accent' },
  failed: { text: 'Processing failed', cls: 'bg-danger-soft text-danger' },
};

/** Saves a change of this memory in the background (no-op in Storybook) */
function useUpdate(memoryId: string) {
  const save = useMemorySave();
  return (patch: MemoryPatch) => save((a) => a.update(memoryId, patch));
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-2xs font-semibold uppercase tracking-wider text-ink-3">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 text-sm">
      <span className="text-ink-3">{label}</span>
      <span className="min-w-0 text-right text-ink">{children}</span>
    </div>
  );
}

export function MemoryScreen(props: MemoryScreenProps) {
  const { data, memory, onNavigate, onOpenMemory, onBack } = props;
  const nav = useNav({ onNavigate, onOpenMemory });
  const actions = useAppActions();
  const update = useUpdate(memory.id);
  const [favorite, setFavorite] = useState(!!memory.favorite);
  const [chatOpen, setChatOpen] = useState(!!props.initialChatOpen);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const goBack = onBack ?? (() => nav.navigate('home'));
  const coverInput = useRef<HTMLInputElement>(null);

  // Processing finished: show the filled-in memory
  useProcessingPoll(memory.status === 'processing' ? [memory.id] : [], () => actions.refresh?.());
  const reprocess = async () => {
    if (!actions.memories) return;
    try {
      await actions.memories.process(memory.id);
      actions.refresh?.();
    } catch (e) {
      actions.reportError?.(e instanceof Error ? e.message : 'Could not start processing');
    }
  };
  const changeCover = async (file: File | undefined) => {
    if (!file || !actions.memories) return;
    try {
      await actions.memories.setCover(memory.id, file);
      actions.refresh?.();
    } catch (e) {
      actions.reportError?.(e instanceof Error ? e.message : 'Could not change the cover');
    }
  };

  const toggleFavorite = () => {
    setFavorite(!favorite);
    update({ favorite: !favorite });
  };
  const remove = async () => {
    if (!actions.memories) return setConfirmDelete(false);
    setDeleting(true);
    try {
      await actions.memories.remove([memory.id]);
      setConfirmDelete(false);
      nav.navigate('home');
    } catch (e) {
      actions.reportError?.(e instanceof Error ? e.message : 'Could not delete');
      setDeleting(false);
    }
  };

  const moreMenu = (trigger: (toggle: () => void) => ReactNode, align: 'left' | 'right' = 'right') => (
    <Menu align={align} trigger={({ toggle }) => trigger(toggle)}>
      <MenuItem icon={<RefreshCw />} onClick={reprocess}>
        Reindex
      </MenuItem>
      <MenuItem icon={<ImagePlus />} onClick={() => coverInput.current?.click()}>
        Change cover
      </MenuItem>
      <MenuItem icon={<Copy />} onClick={() => void navigator.clipboard?.writeText(window.location.href)}>
        Copy link
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<Trash2 />} danger onClick={() => setConfirmDelete(true)}>
        Delete
      </MenuItem>
    </Menu>
  );

  return (
    <AppFrame
      data={data}
      active="memory"
      mobileTitle={kindMeta[memory.kind].label}
      onBack={goBack}
      hideBottomNav
      onNavigate={onNavigate}
      onOpenMemory={onOpenMemory}
      mobileActions={moreMenu((toggle) => (
        <IconButton label="More" onClick={toggle}>
          <MoreHorizontal />
        </IconButton>
      ))}
    >
      <div className="mx-auto w-full max-w-[1180px] px-4 pb-28 pt-5 sm:px-6 lg:px-10 lg:pb-16 lg:pt-8">
        <button
          onClick={goBack}
          className="mb-6 hidden items-center gap-1.5 text-sm text-ink-3 transition-colors hover:text-ink lg:inline-flex"
        >
          <ArrowLeft className="size-4" />
          Feed
        </button>

        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
          <input
            ref={coverInput}
            type="file"
            hidden
            accept="image/*"
            aria-label="Choose a cover"
            onChange={(e) => {
              void changeCover(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <MainColumn {...props} onOpenMemory={nav.openMemory} onAsk={() => setChatOpen(true)} onRetry={reprocess} />

          <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-8 lg:w-[320px]">
            {/* Actions (desktop) */}
            <div className="hidden items-center gap-2 lg:flex">
              <Button icon={<Sparkles className="size-4" />} className="flex-1" onClick={() => setChatOpen(true)}>
                Ask AI
              </Button>
              <IconButton
                label={favorite ? 'Remove from favorites' : 'Add to favorites'}
                variant="outline"
                onClick={toggleFavorite}
              >
                <Star className={cn(favorite && 'fill-amber-400 text-amber-400')} />
              </IconButton>
              {moreMenu((toggle) => (
                <IconButton label="More" variant="outline" onClick={toggle}>
                  <MoreHorizontal />
                </IconButton>
              ))}
            </div>
            <SidebarCards {...props} />
          </aside>
        </div>

        {props.related.length > 0 && (
          <section className="mt-14 border-t border-line pt-8">
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-ink">Related memories</h2>
                <p className="mt-0.5 text-[13px] text-ink-3">Found by meaning — AI compared the content</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
              {props.related.slice(0, 4).map((m) => (
                <MemoryCard key={m.id} memory={m} collections={data.collections} onOpen={(x) => nav.openMemory(x.id)} />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Mobile action bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-canvas/90 px-4 pt-2 pb-safe backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-md items-center gap-2 pb-1">
          <IconButton label={favorite ? 'Remove from favorites' : 'Add to favorites'} variant="outline" onClick={toggleFavorite}>
            <Star className={cn(favorite && 'fill-amber-400 text-amber-400')} />
          </IconButton>
          <Button icon={<Sparkles className="size-4" />} className="flex-1" onClick={() => setChatOpen(true)}>
            Ask AI
          </Button>
          {moreMenu(
            (toggle) => (
              <IconButton label="More" variant="outline" onClick={toggle}>
                <MoreHorizontal />
              </IconButton>
            ),
            'right'
          )}
        </div>
      </div>

      <Drawer open={chatOpen} onClose={() => setChatOpen(false)} width={440}>
        <ChatPanel
          title="Ask about this memory"
          context={memory.title}
          messages={props.chat ?? []}
          scope={{ scope: 'memory', memoryId: memory.id }}
          suggestions={['Summarize it', 'What’s the key point?', 'Find similar on the web']}
          onClose={() => setChatOpen(false)}
          onOpenMemory={nav.openMemory}
        />
      </Drawer>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        size="sm"
        title="Delete this memory?"
        description="The memory, its tags, chat and search index will be deleted. This can’t be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 className="size-4" />}
              onClick={remove}
              disabled={deleting}
              className="bg-danger text-white hover:bg-danger/90"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </>
        }
      >
        <div className="flex items-center gap-3 rounded-xl bg-surface-2 p-3">
          <KindIcon kind={memory.kind} />
          <span className="truncate text-sm font-medium text-ink">{memory.title}</span>
        </div>
      </Dialog>
    </AppFrame>
  );
}

/* ================= Main column ================= */

/** Product: price, store, a link to buy */
function ProductPanel({ memory }: { memory: Memory }) {
  const p = memory.product;
  return (
    <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-card">
      {p?.price !== undefined && (
        <div>
          <div className="font-display text-[28px] font-semibold leading-none tabular-nums text-ink">
            {formatPrice(p.price, p.currency)}
          </div>
          {p.quantity && p.quantity > 1 && <div className="mt-1 text-xs text-ink-3">× {p.quantity}</div>}
        </div>
      )}
      {storeName(memory) && (
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-kind-shop-soft text-kind-shop">
            {memory.url ? (
              <img src={`https://www.google.com/s2/favicons?domain=${domain(memory.url)}&sz=64`} alt="" className="size-4 rounded" />
            ) : (
              <Store className="size-4" />
            )}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium text-ink">{storeName(memory)}</div>
            <div className="text-xs text-ink-3">Store</div>
          </div>
        </div>
      )}
      {memory.url && (
        <a href={memory.url} target="_blank" rel="noreferrer" className="ml-auto">
          <Button size="sm" variant="outline" iconRight={<ExternalLink className="size-3.5" />}>
            Open in store
          </Button>
        </a>
      )}
    </div>
  );
}

/**
 * Saved AI answer: the question, what was found in your memories,
 * and — separately — what AI added from its own knowledge and the web.
 */
function AnswerContent({ memory, onOpenMemory, onAsk }: { memory: Memory; onOpenMemory?: (id: string) => void; onAsk?: () => void }) {
  const { chat, refresh, reportError } = useAppActions();
  const [asking, setAsking] = useState(false);
  const a = memory.answer;
  if (!a) return null;
  const askAgain = async () => {
    if (!chat || asking) return;
    setAsking(true);
    try {
      await chat.refreshAnswer(memory.id);
      // The page shows the new answer
      refresh?.();
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Couldn’t ask again');
    } finally {
      setAsking(false);
    }
  };
  const mem = a.sources.filter((s) => s.memoryId);
  const web = a.sources.filter((s) => !s.memoryId);
  return (
    <>
      <div className="mt-5 flex items-start gap-3 rounded-2xl bg-ink px-4 py-3.5 text-canvas">
        <MessageCircle className="mt-0.5 size-4 shrink-0 opacity-70" />
        <div className="min-w-0 flex-1">
          <div className="text-2xs font-semibold uppercase tracking-wider opacity-60">You asked</div>
          <p className="mt-0.5 text-[15px] leading-6">{a.question}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          icon={<RefreshCw className={cn('size-3.5', asking && 'animate-spin')} />}
          onClick={askAgain}
          disabled={asking}
        >
          {asking ? 'Asking again…' : 'Ask again with fresh data'}
        </Button>
        <Button size="sm" variant="ghost" icon={<Sparkles className="size-3.5" />} onClick={onAsk}>
          Continue in chat
        </Button>
      </div>

      <section className="mt-8">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
          <span className="flex size-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <BrainCircuit className="size-4" />
          </span>
          From your memory
          <span className="font-normal text-ink-3">· {mem.length} memories</span>
        </h2>
        <div className="prose-memory" dangerouslySetInnerHTML={{ __html: a.fromMemory }} />
        {mem.length > 0 && (
          <div className="mt-4 grid gap-1.5 sm:grid-cols-2">
            {mem.map((s, i) => (
              <button
                key={s.memoryId}
                onClick={() => onOpenMemory?.(s.memoryId!)}
                className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2 text-left text-sm text-ink-2 transition-colors hover:border-accent/40 hover:text-ink"
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded bg-surface-2 text-2xs font-semibold text-ink-3">{i + 1}</span>
                <FileText className="size-3.5 shrink-0 text-accent" />
                <span className="truncate">{s.title}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {a.beyond && (
        <section className="mt-8 rounded-3xl border border-dashed border-kind-link/35 bg-kind-link-soft/40 p-4 sm:p-6">
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink">
            <span className="flex size-7 items-center justify-center rounded-lg bg-kind-link-soft text-kind-link">
              <Globe className="size-4" />
            </span>
            Beyond your memory
          </h2>
          <p className="mb-4 pl-9 text-xs text-ink-3">AI’s own knowledge and web search — not from your archive. Worth double-checking.</p>
          <div className="prose-memory" dangerouslySetInnerHTML={{ __html: a.beyond }} />
          {web.length > 0 && (
            <div className="mt-4 space-y-1">
              {web.map((s) => (
                <a
                  key={s.url}
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-ink-2 transition-colors hover:bg-surface hover:text-ink"
                >
                  <img src={`https://www.google.com/s2/favicons?domain=${domain(s.url)}&sz=32`} alt="" className="size-4 rounded-sm" />
                  <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  <span className="shrink-0 text-xs text-ink-3">{domain(s.url)}</span>
                </a>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** The content editor's toolbar: document.execCommand commands */
const EDITOR_TOOLS: { icon: ReactNode; label: string; command: string; value?: string }[] = [
  { icon: <Bold />, label: 'Bold', command: 'bold' },
  { icon: <Italic />, label: 'Italic', command: 'italic' },
  { icon: <Heading2 />, label: 'Heading', command: 'formatBlock', value: '<h2>' },
  { icon: <List />, label: 'List', command: 'insertUnorderedList' },
  { icon: <Link2 />, label: 'Link', command: 'createLink' },
  { icon: <Quote />, label: 'Quote', command: 'formatBlock', value: '<blockquote>' },
];

function MainColumn({ memory, initialEditing, onOpenMemory, onAsk, onRetry }: MemoryScreenProps & { onAsk?: () => void; onRetry?: () => void }) {
  const isAnswer = memory.kind === 'answer';
  const images = memoryImages(memory);
  const update = useUpdate(memory.id);
  const [title, setTitle] = useState(memory.title);
  const [savedTitle, setSavedTitle] = useState(memory.title);
  const [editingTitle, setEditingTitle] = useState(false);
  const [editing, setEditing] = useState(!!initialEditing);
  const [note, setNote] = useState(memory.note ?? '');
  const [savedNote, setSavedNote] = useState(memory.note ?? '');
  const editorRef = useRef<HTMLDivElement>(null);
  const source = memory.source ? sourceMeta[memory.source] : null;
  const [content, setContent] = useState(
    memory.content ?? (memory.excerpt ? `<p>${memory.excerpt.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : '')
  );

  const finishTitle = () => {
    setEditingTitle(false);
    const t = title.trim();
    if (!t) return setTitle(savedTitle);
    if (t !== savedTitle) {
      setSavedTitle(t);
      update({ title: t });
    }
  };
  const saveNote = () => {
    if (note.trim() === savedNote.trim()) return;
    setSavedNote(note);
    update({ note });
  };
  /** Formatting in the editor; the server sanitizes whatever comes out */
  const format = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  };
  const saveContent = () => {
    const html = editorRef.current?.innerHTML ?? content;
    setContent(html);
    setEditing(false);
    update({ content: html });
  };

  return (
    <article className="min-w-0 flex-1 lg:max-w-[720px]">
      {/* Metadata */}
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-ink-3">
        <span className={cn('inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 font-medium', kindMeta[memory.kind].bg, kindMeta[memory.kind].fg)}>
          <KindIcon kind={memory.kind} size="sm" className="bg-transparent" />
          {kindMeta[memory.kind].label}
        </span>
        {source && (
          <span className="inline-flex items-center gap-1.5">
            <source.icon className="size-3.5" />
            {source.label}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="size-3.5" />
          {formatLong(memory.createdAt)}
        </span>
      </div>

      {/* Title */}
      {editingTitle ? (
        <textarea
          autoFocus
          rows={2}
          value={title}
          aria-label="Title"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={finishTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setTitle(savedTitle);
              setEditingTitle(false);
            }
          }}
          className="-mx-2 w-[calc(100%+1rem)] resize-none rounded-xl bg-surface px-2 font-display text-[28px] font-semibold leading-tight tracking-tight text-ink ring-2 ring-accent/30 focus:outline-none sm:text-[38px]"
        />
      ) : (
        <h1
          onClick={() => setEditingTitle(true)}
          title="Click to edit"
          className="group -mx-2 cursor-text rounded-xl px-2 font-display text-[28px] font-semibold leading-tight tracking-tight text-ink transition-colors hover:bg-surface-2/70 sm:text-[38px]"
        >
          {title}
          <Pencil className="ml-2 inline size-4 align-middle text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
        </h1>
      )}

      {/* Link to original */}
      {memory.kind === 'link' && memory.url && (
        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-2.5 shadow-card">
          <img src={`https://www.google.com/s2/favicons?domain=${domain(memory.url)}&sz=64`} alt="" className="size-5 rounded" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-ink">{domain(memory.url)}</div>
            <div className="truncate text-xs text-ink-3">{memory.url}</div>
          </div>
          <a href={memory.url} target="_blank" rel="noreferrer" onClick={() => update({ read: true })}>
            <Button size="sm" variant="outline" iconRight={<ExternalLink className="size-3.5" />}>
              <span className="max-sm:hidden">Open original</span>
              <span className="sm:hidden">Open</span>
            </Button>
          </a>
        </div>
      )}

      {/* Media */}
      {memory.kind === 'file' ? (
        <div className="mt-6 flex flex-wrap items-center gap-4 rounded-3xl border border-line bg-kind-file-soft p-5">
          <div className="relative flex h-20 w-16 shrink-0 items-end justify-center rounded-lg bg-surface pb-2 shadow-card">
            <span className="absolute right-0 top-0 size-4 rounded-bl-lg bg-kind-file/20" />
            <span className="text-xs font-bold tracking-wide text-kind-file">
              {memory.fileName?.split('.').pop()?.toUpperCase()}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-ink">{memory.fileName}</div>
            <div className="mt-0.5 text-sm text-ink-3">{memory.fileSize} · text extracted for search</div>
          </div>
          {memory.fileUrl && (
            <div className="flex gap-2">
              <a href={memory.fileUrl} target="_blank" rel="noreferrer">
                <Button variant="outline" size="sm" icon={<Eye className="size-4" />} tabIndex={-1}>
                  Preview
                </Button>
              </a>
              <a href={`${memory.fileUrl}?download`} download={memory.fileName}>
                <Button variant="secondary" size="sm" icon={<Download className="size-4" />} tabIndex={-1}>
                  Download
                </Button>
              </a>
            </div>
          )}
        </div>
      ) : memory.kind === 'image' || images.length > 1 ? (
        images.length > 0 && <MemoryGallery images={images} title={memory.title} />
      ) : (
        memory.image && (
          <figure
            className={cn(
              'mt-6 overflow-hidden rounded-3xl border border-line shadow-card',
              memory.kind === 'product' ? 'bg-white sm:max-w-md' : 'bg-surface-2'
            )}
          >
            <img
              src={memory.image}
              alt=""
              className={cn('w-full object-cover', memory.kind === 'product' ? 'aspect-square' : 'aspect-[1.9]')}
            />
          </figure>
        )
      )}

      {memory.kind === 'product' && <ProductPanel memory={memory} />}
      {isAnswer && <AnswerContent memory={memory} onOpenMemory={onOpenMemory} onAsk={onAsk} />}

      {/* AI summary / processing */}
      {isAnswer ? null : memory.status === 'processing' ? (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-accent/20 bg-accent-soft p-4">
          <Sparkles className="size-5 shrink-0 animate-pulse text-accent" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-ink">AI is processing this memory…</div>
            <div className="mt-0.5 text-[13px] text-ink-2">Reading the text, picking tags and a category. Usually takes under a minute.</div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-surface/70">
              <div className="h-full w-2/3 animate-pulse rounded-full bg-accent" />
            </div>
          </div>
        </div>
      ) : memory.status === 'failed' ? (
        <div role="alert" className="mt-6 flex items-start gap-3 rounded-2xl border border-danger/20 bg-danger-soft p-4">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-danger" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-ink">Couldn’t process this memory</div>
            <div className="mt-0.5 text-[13px] text-ink-2">{memory.error ?? 'Something went wrong while reading it.'}</div>
          </div>
          {onRetry && (
            <Button size="sm" variant="outline" icon={<RefreshCw className="size-3.5" />} onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      ) : (
        memory.summary && (
          <div className="mt-6 rounded-2xl border border-accent/15 bg-accent-soft/70 p-4 sm:p-5">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
              <Sparkles className="size-3.5" />
              AI summary
            </div>
            <p className="text-[15px] leading-7 text-ink">{memory.summary}</p>
          </div>
        )
      )}

      {/* Content */}
      {!isAnswer && (content || editing) && (
        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-2xs font-semibold uppercase tracking-wider text-ink-3">
              {memory.kind === 'image' ? 'Description' : 'Content'}
            </h2>
            {!editing && (
              <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
          </div>
          {editing ? (
            <div className="overflow-hidden rounded-2xl border border-accent/40 bg-surface ring-4 ring-accent/10">
              <div className="flex flex-wrap items-center gap-0.5 border-b border-line bg-surface-2/60 px-2 py-1.5">
                {EDITOR_TOOLS.map((b) => (
                  // mousedown keeps the selection in the editor
                  <IconButton
                    key={b.label}
                    label={b.label}
                    size="sm"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const value = b.command === 'createLink' ? window.prompt('Link address') : b.value;
                      if (b.command !== 'createLink' || value) format(b.command, value ?? undefined);
                    }}
                  >
                    {b.icon}
                  </IconButton>
                ))}
                <span className="ml-auto pr-2 text-xs text-ink-3">The memory is reindexed after saving</span>
              </div>
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                role="textbox"
                aria-multiline="true"
                aria-label="Content"
                className="prose-memory min-h-[240px] px-5 py-4 focus:outline-none"
                dangerouslySetInnerHTML={{ __html: content || '<p></p>' }}
              />
              <div className="flex justify-end gap-2 border-t border-line px-3 py-2.5">
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button size="sm" onClick={saveContent}>
                  Save
                </Button>
              </div>
            </div>
          ) : (
            <div className="prose-memory" dangerouslySetInnerHTML={{ __html: content }} />
          )}
        </section>
      )}

      {/* Personal note */}
      <section className="mt-8 rounded-2xl border border-kind-note/20 bg-kind-note-soft/60 p-4 sm:p-5">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-kind-note">
          <Pencil className="size-3.5" />
          Why I saved it
        </div>
        <textarea
          aria-label="Why I saved it"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={saveNote}
          rows={2}
          placeholder="Add context: why it matters, who it’s from, when it’ll be useful. It helps you find it later."
          className="w-full resize-none bg-transparent font-display text-[16px] leading-7 text-ink placeholder:font-sans placeholder:text-sm placeholder:text-ink-3 focus:outline-none"
        />
      </section>
    </article>
  );
}

/* ================= Sidebar ================= */

/**
 * To-do for a memory: a checkbox with a verb ("To watch" → "Watched"),
 * a deadline (goes to the calendar) and who it's for (contact book).
 */
function TodoCard({ memory, contacts }: { memory: Memory; contacts: Contact[] }) {
  const [todo, setTodo] = useState<Todo | undefined>(memory.todo);
  const [people, setPeople] = useState(memory.forContactIds ?? []);
  const [picker, setPicker] = useState(false);
  const update = useUpdate(memory.id);
  const suggested = suggestVerb(memory);
  const picked = contactsByIds(contacts, people);

  const changeTodo = (next: Todo | undefined) => {
    setTodo(next);
    update({ todo: next ? { verb: next.verb, done: next.done, due: next.due } : null });
  };
  const changePeople = (ids: string[]) => {
    setPeople(ids);
    update({ forContactIds: ids });
  };

  const peopleRow = (
    <div className="flex min-h-9 items-start justify-between gap-3 py-1.5 text-sm">
      <span className="pt-1.5 text-ink-3">For</span>
      <ContactChips
        people={picked}
        onRemove={(id) => changePeople(people.filter((x) => x !== id))}
        onAdd={() => setPicker(true)}
        addLabel={picked.length ? 'Add' : 'Someone'}
      />
    </div>
  );

  return (
    <>
      {!todo ? (
        <Card title="To-do">
          <p className="text-sm text-ink-2">Need to do something with it?</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[suggested, ...todoVerbs.filter((v) => v !== suggested && v !== 'do'), ...(suggested === 'do' ? [] : ['do' as TodoVerb])]
              .slice(0, 5)
              .map((v) => {
                const Icon = todoMeta[v].icon;
                return (
                  <button
                    key={v}
                    onClick={() => changeTodo({ verb: v, done: false })}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors [&_svg]:size-3.5',
                      v === suggested
                        ? 'border-accent/40 bg-accent-soft text-accent hover:border-accent'
                        : 'border-line text-ink-2 hover:border-line-strong hover:text-ink'
                    )}
                  >
                    <Icon />
                    {todoMeta[v].verb}
                    {v === suggested && <Sparkles className="!size-3 opacity-70" />}
                  </button>
                );
              })}
          </div>
          {picked.length > 0 && <div className="mt-3 border-t border-line/60 pt-1.5">{peopleRow}</div>}
        </Card>
      ) : (
        <section
          className={cn(
            'rounded-2xl border p-4 shadow-card transition-colors',
            todo.done ? 'border-success/30 bg-success-soft/50' : 'border-line bg-surface'
          )}
        >
          <div className="flex items-center gap-3">
            <TodoCheck verb={todo.verb} done={todo.done} size="lg" onToggle={() => changeTodo({ ...todo, done: !todo.done })} />
            <div className="min-w-0 flex-1">
              <div className={cn('text-[15px] font-semibold', todo.done ? 'text-success' : 'text-ink')}>
                {todo.done ? todoMeta[todo.verb].done : todoMeta[todo.verb].todo}
              </div>
              <div className="text-xs text-ink-3">
                {todo.done ? 'Nice! Tap to undo' : `Tap the circle when it’s ${todoMeta[todo.verb].done.toLowerCase()}`}
              </div>
            </div>
            <Menu
              trigger={({ toggle }) => (
                <IconButton label="To-do options" size="sm" onClick={toggle}>
                  <MoreHorizontal />
                </IconButton>
              )}
            >
              {todoVerbs.map((v) => {
                const Icon = todoMeta[v].icon;
                return (
                  <MenuItem key={v} icon={<Icon />} onClick={() => changeTodo({ ...todo, verb: v })}>
                    {todoMeta[v].todo}
                  </MenuItem>
                );
              })}
              <MenuSeparator />
              <MenuItem icon={<X />} danger onClick={() => changeTodo(undefined)}>
                Remove to-do
              </MenuItem>
            </Menu>
          </div>
          {!todo.done && (
            <div className="mt-3 divide-y divide-line/60 border-t border-line/60">
              <div className="flex min-h-11 items-center justify-between gap-3 text-sm">
                <span className="text-ink-3">Deadline</span>
                <DuePicker value={todo.due} onChange={(due) => changeTodo({ ...todo, due })} align="right" placeholder="Add" />
              </div>
              {peopleRow}
            </div>
          )}
        </section>
      )}
      <ContactPicker open={picker} onClose={() => setPicker(false)} contacts={contacts} initial={people} onDone={changePeople} />
    </>
  );
}

function SidebarCards({ data, memory, categories: known }: MemoryScreenProps) {
  const [tags, setTags] = useState(memory.tags);
  const [suggested, setSuggested] = useState(memory.suggestedTags ?? []);
  const [draft, setDraft] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [category, setCategory] = useState(memory.category);
  const [colIds, setColIds] = useState(memory.collectionIds);
  const [picker, setPicker] = useState(false);
  const [aiCategory, setAiCategory] = useState(memory.category ? undefined : memory.suggestedCategory);
  const update = useUpdate(memory.id);
  const source = memory.source ? sourceMeta[memory.source] : null;
  const memoryCollections = data.collections.filter((c) => colIds.includes(c.id));
  const categories = mergeCategories([...(known ?? []), ...(category ? [category] : [])]);

  const changeTags = (next: string[]) => {
    setTags(next);
    setSuggested((s) => s.filter((t) => !next.includes(t)));
    update({ tags: next });
  };
  const addTag = () => {
    const t = draft.trim().toLowerCase();
    if (t && !tags.includes(t)) changeTags([...tags, t]);
    setDraft('');
    setAddingTag(false);
  };
  const pickCategory = (c: string) => {
    setCategory(c);
    if (c === aiCategory) setAiCategory(undefined);
    update({ category: c });
  };
  const changeCollections = (ids: string[]) => {
    setColIds(ids);
    update({ collectionIds: ids });
  };

  return (
    <>
      {memory.kind !== 'answer' && <TodoCard memory={memory} contacts={data.contacts ?? []} />}

      <Card title="Details">
        <div className="divide-y divide-line/60">
          <DetailRow label="Date">
            <button className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 hover:bg-surface-2">
              {formatLong(memory.createdAt)}
              <Pencil className="size-3 text-ink-3" />
            </button>
          </DetailRow>
          <DetailRow label="Category">
            <Menu
              trigger={({ toggle }) => (
                <button
                  onClick={toggle}
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 text-[13px] font-medium text-ink hover:border-line-strong"
                >
                  {category ?? 'None'}
                  <ChevronDown className="size-3.5 text-ink-3" />
                </button>
              )}
            >
              {categories.map((c) => (
                <MenuItem key={c} onClick={() => pickCategory(c)}>
                  {c}
                </MenuItem>
              ))}
            </Menu>
          </DetailRow>
          {aiCategory && !category && (
            <div className="flex items-center justify-end gap-2 pb-2 text-xs text-ink-3">
              <Sparkles className="size-3 text-accent" />
              AI suggests:
              <button onClick={() => pickCategory(aiCategory)} className="font-medium text-accent hover:underline">
                {aiCategory}
              </button>
            </div>
          )}
          <DetailRow label="Type">
            <span className="inline-flex items-center gap-1.5">
              <KindIcon kind={memory.kind} size="sm" />
              {kindMeta[memory.kind].label}
            </span>
          </DetailRow>
          <DetailRow label="Status">
            <span className={cn('rounded-md px-1.5 py-0.5 text-xs font-medium', statusLabel[memory.status].cls)}>
              {statusLabel[memory.status].text}
            </span>
          </DetailRow>
          {source && (
            <DetailRow label="Source">
              <span className="inline-flex items-center gap-1.5 text-ink-2">
                <source.icon className="size-3.5" />
                {shortSource[memory.source!]}
              </span>
            </DetailRow>
          )}
        </div>
      </Card>

      <Card
        title="Tags"
        action={
          !addingTag && (
            <button onClick={() => setAddingTag(true)} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
              <Plus className="size-3.5" />
              tag
            </button>
          )
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <Tag key={t} onRemove={() => changeTags(tags.filter((y) => y !== t))}>
              {t}
            </Tag>
          ))}
          {addingTag && (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={addTag}
              onKeyDown={(e) => e.key === 'Enter' && addTag()}
              placeholder="new tag"
              className="h-7 w-28 rounded-full border border-accent/50 bg-surface px-2.5 text-[13px] text-ink placeholder:text-ink-3 focus:outline-none focus:ring-4 focus:ring-accent/10"
            />
          )}
          {!tags.length && !addingTag && <span className="text-sm text-ink-3">No tags yet</span>}
        </div>
        {suggested.length > 0 && (
          <div className="mt-3.5 border-t border-dashed border-line pt-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs text-ink-3">
              <Sparkles className="size-3 text-accent" />
              AI suggests — click to add
            </div>
            <div className="flex flex-wrap gap-1.5">
              {suggested.map((t) => (
                <Tag
                  key={t}
                  variant="suggested"
                  onClick={() => changeTags([...tags, t])}
                >
                  {t}
                </Tag>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card
        title="Collections"
        action={
          <button onClick={() => setPicker(true)} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
            <Plus className="size-3.5" />
            Add
          </button>
        }
      >
        {memoryCollections.length ? (
          <div className="space-y-1">
            {memoryCollections.map((c) => (
              <div key={c.id} className="group flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-surface-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-surface-2 text-base group-hover:bg-surface">{c.emoji}</span>
                <span className="flex-1 truncate text-sm font-medium text-ink">{c.name}</span>
                <button
                  aria-label={`Remove from ${c.name}`}
                  onClick={() => changeCollections(colIds.filter((y) => y !== c.id))}
                  className="px-1 text-xs text-ink-3 opacity-0 hover:text-danger group-hover:opacity-100"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : (
          <button
            onClick={() => setPicker(true)}
            className="w-full rounded-xl border border-dashed border-line-strong px-3 py-3 text-sm text-ink-3 transition-colors hover:border-accent hover:text-accent"
          >
            Add to collection
          </button>
        )}
      </Card>

      <CollectionPicker open={picker} onClose={() => setPicker(false)} collections={data.collections} initial={colIds} onDone={changeCollections} />
    </>
  );
}
