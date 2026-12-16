'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Globe,
  Image as ImageIcon,
  ImagePlus,
  FileText,
  NotebookPen,
  ShoppingBag,
  UploadCloud,
  Sparkles,
  Loader2,
  X,
} from 'lucide-react';
import type { Collection, Contact, LinkPreview, Memory, MemoryKind, NewMemory, TodoVerb } from '../types';
import { cn } from '../lib/cn';
import { domain } from '../lib/format';
import { useResetOn } from '../lib/hooks';
import { Dialog, MenuItem, Popover } from '../primitives/Overlay';
import { Button } from '../primitives/Button';
import { Input, Label, Textarea } from '../primitives/Field';
import { Tag } from '../primitives/Display';
import { kindMeta } from '../memory/kind';
import { todoMeta, todoVerbs } from '../memory/todo';
import { suggestVerb } from '../lib/todo';
import { useAppActions, useProcessingPoll } from '../layout/AppActions';
import { DuePicker } from './Calendar';
import { ContactChips, ContactPicker, contactsByIds } from './Contacts';

type CaptureKind = NewMemory['kind'];

const tabs: { kind: CaptureKind; label: string; icon: typeof Globe }[] = [
  { kind: 'note', label: 'Note', icon: NotebookPen },
  { kind: 'link', label: 'Link', icon: Globe },
  { kind: 'image', label: 'Photo', icon: ImageIcon },
  { kind: 'product', label: 'Product', icon: ShoppingBag },
  { kind: 'file', label: 'File', icon: FileText },
];

/** What happens after Save, per type (AI steps join in with the AI stage) */
const stepsFor: Record<CaptureKind, string[]> = {
  note: ['Saving'],
  link: ['Saving', 'Reading the page'],
  product: ['Saving', 'Reading the product page'],
  image: ['Saving', 'Reading the photos'],
  file: ['Saving', 'Extracting the text'],
};

/** Same rule as the server: any http(s) URL with a host (intranet names included) */
function isHttpUrl(s: string) {
  try {
    const u = new URL(s.trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
  } catch {
    return false;
  }
}
const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif';
const isPhoto = (f: File) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name);
const FILE_ACCEPT = '.pdf,.docx,.txt,.md,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Object URLs for picked photos, released when the list changes */
function useObjectUrls(files: File[]) {
  const urls = useMemo(() => files.map((f) => (typeof URL !== 'undefined' ? URL.createObjectURL(f) : '')), [files]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  return urls;
}

/** Preview of a typed link (debounced); in Storybook — the demo preview */
function useLinkPreview(url: string, enabled: boolean, demo?: LinkPreview) {
  const { memories } = useAppActions();
  const [state, setState] = useState<{ url: string; data?: LinkPreview; error?: string; loading: boolean } | null>(null);
  const u = url.trim();
  const live = !demo && !!memories && enabled && isHttpUrl(u);
  useEffect(() => {
    if (!live || !memories) return;
    let cancelled = false;
    const t = setTimeout(() => {
      memories
        .preview(u)
        .then((data) => !cancelled && setState({ url: u, data, loading: false }))
        .catch((e: unknown) => !cancelled && setState({ url: u, error: e instanceof Error ? e.message : 'No preview', loading: false }));
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [u, live, memories]);
  if (demo && enabled && url) return { url, data: demo, loading: false };
  if (!live) return null;
  // A result for an older URL means the new one is still loading
  return state?.url === u ? state : { url: u, loading: true };
}

export function CaptureDialog({
  open,
  onClose,
  collections,
  contacts = [],
  initialKind = 'note',
  initialStage = 'form',
  initialTodo,
  initialFiles,
  onOpenMemory,
  demo,
}: {
  open: boolean;
  onClose: () => void;
  collections: Collection[];
  contacts?: Contact[];
  initialKind?: MemoryKind;
  /** For Storybook: start at the processing stage */
  initialStage?: 'form' | 'processing';
  /** For Storybook: start with a to-do */
  initialTodo?: { verb: TodoVerb; due?: string; forContactIds?: string[] };
  /** Files dropped onto quick capture */
  initialFiles?: File[];
  /** "Open memory" after saving */
  onOpenMemory?: (id: string) => void;
  /** For Storybook (no server): a filled-in form */
  demo?: { url?: string; preview?: LinkPreview; images?: string[]; price?: string; store?: string };
}) {
  const { memories, reportError } = useAppActions();
  const [kind, setKind] = useState<CaptureKind>(initialKind === 'answer' ? 'note' : initialKind);
  const [todo, setTodo] = useState<{ verb: TodoVerb; due?: string } | null>(
    initialTodo ?? (initialKind === 'product' ? { verb: 'buy' } : null)
  );
  const [forIds, setForIds] = useState<string[]>(initialTodo?.forContactIds ?? []);
  const [contactPicker, setContactPicker] = useState(false);
  const [stage, setStage] = useState(initialStage);
  const [picked, setPicked] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [url, setUrl] = useState(demo?.url ?? '');
  const [why, setWhy] = useState('');
  const [price, setPrice] = useState(demo?.price ?? '');
  const [store, setStore] = useState(demo?.store ?? '');
  const [files, setFiles] = useState<File[]>(initialFiles ?? []);
  const [dragging, setDragging] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Memory | null>(null);
  const [demoStep, setDemoStep] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileUrls = useObjectUrls(files);
  const photoSrcs = files.length ? fileUrls : (demo?.images ?? []);

  const preview = useLinkPreview(url, kind === 'link' || kind === 'product', demo?.preview);
  const found = preview?.data?.product;
  // The page's price and store fill empty fields once
  useResetOn(kind === 'product' ? found : undefined, () => {
    if (kind !== 'product' || !found) return;
    if (found.price !== undefined && !price) setPrice(String(found.price));
    if (found.store && !store) setStore(found.store);
  });

  // Real progress: the saved memory is polled until processing ends
  useProcessingPoll(saved?.status === 'processing' ? [saved.id] : [], setSaved, 1500);
  const steps = stepsFor[kind];
  const failed = saved?.status === 'failed';
  const step = memories ? (!saved ? 0 : saved.status === 'processing' ? 1 : steps.length) : demoStep;
  const done = step >= steps.length;

  // Storybook: a timed walk through the steps
  useEffect(() => {
    if (memories || stage !== 'processing' || demoStep >= steps.length) return;
    const t = setTimeout(() => setDemoStep((s) => s + 1), 900);
    return () => clearTimeout(t);
  }, [memories, stage, demoStep, steps.length]);

  const close = () => {
    onClose();
    setTimeout(() => {
      setStage('form');
      setDemoStep(0);
      setSaved(null);
    }, 200);
  };

  const pickFiles = (list: FileList | File[] | null) => {
    const incoming = Array.from(list ?? []);
    if (!incoming.length) return;
    setFormError(null);
    if (kind === 'file') setFiles(incoming.slice(0, 1));
    else setFiles((f) => [...f, ...incoming.filter(isPhoto)].slice(0, 20));
  };

  const canSave =
    kind === 'note'
      ? !!(title.trim() || text.trim())
      : kind === 'link'
        ? isHttpUrl(url)
        : kind === 'product'
          ? // A link, or a photo of the product / its price tag (AI reads it)
            url.trim()
            ? isHttpUrl(url)
            : files.length > 0
        : kind === 'image'
          ? files.length > 0 || !memories
          : files.length === 1 || !memories;

  const save = async () => {
    setFormError(null);
    if (!memories) return setStage('processing');
    const input: NewMemory = {
      kind,
      note: why.trim() || undefined,
      collectionIds: picked.length ? picked : undefined,
      tags: tags.length ? tags : undefined,
      todo: todo ?? undefined,
      forContactIds: forIds.length ? forIds : undefined,
    };
    if (kind === 'note') Object.assign(input, { title: title.trim() || undefined, text });
    if (kind === 'link' || kind === 'product') input.url = url.trim() || undefined;
    if (kind === 'product') {
      const n = Number(price.replace(',', '.').replace(/[^\d.]/g, ''));
      input.product = {
        price: price.trim() && Number.isFinite(n) ? n : undefined,
        currency: price.trim() && found?.currency ? found.currency : undefined,
        store: store.trim() || undefined,
      };
    }
    setStage('processing');
    try {
      setSaved(await memories.create(input, kind === 'image' || kind === 'file' || kind === 'product' ? files : []));
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not save';
      setFormError(message);
      reportError?.(message);
      setStage('form');
    }
  };

  if (stage === 'processing') {
    return (
      <Dialog open={open} onClose={close} size="sm" hideClose>
        <div className="flex flex-col items-center pb-2 pt-6 text-center">
          <div
            className={cn(
              'mb-5 flex size-16 items-center justify-center rounded-2xl transition-colors',
              failed ? 'bg-danger-soft text-danger' : done ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent'
            )}
          >
            {failed ? (
              <AlertTriangle className="size-7" />
            ) : done ? (
              <Check className="size-7" strokeWidth={2.5} />
            ) : (
              <Sparkles className="size-7 animate-pulse" />
            )}
          </div>
          <h2 className="font-display text-xl font-semibold text-ink">
            {failed ? 'Saved, but couldn’t read it' : done ? 'Got it!' : 'Processing your memory…'}
          </h2>
          <p className="mt-1 text-sm text-ink-3">
            {failed
              ? (saved?.error ?? 'Processing failed') + ' — you can retry from the memory'
              : done
                ? 'It’s in your feed now'
                : 'You can close this window — processing will continue'}
          </p>
          <ol className="mt-6 w-full space-y-2.5 text-left">
            {steps.map((s, i) => {
              const bad = failed && i === steps.length - 1;
              return (
                <li key={s} className="flex items-center gap-3 text-sm">
                  <span
                    className={cn(
                      'flex size-6 shrink-0 items-center justify-center rounded-full border transition-all [&_svg]:size-3.5',
                      bad && 'border-danger bg-danger text-white',
                      !bad && i < step && 'border-success bg-success text-white',
                      !bad && i === step && 'border-accent text-accent',
                      !bad && i > step && 'border-line text-transparent'
                    )}
                  >
                    {bad ? <X strokeWidth={3} /> : i < step ? <Check strokeWidth={3} /> : i === step ? <Loader2 className="animate-spin" /> : null}
                  </span>
                  <span className={cn(i <= step ? 'text-ink' : 'text-ink-3')}>{s}</span>
                </li>
              );
            })}
          </ol>
          <Button
            block
            className="mt-7"
            variant={done ? 'primary' : 'secondary'}
            onClick={() => {
              if (done && saved && onOpenMemory) {
                onOpenMemory(saved.id);
                close();
              } else close();
            }}
          >
            {done ? 'Open memory' : 'Minimize'}
          </Button>
        </div>
      </Dialog>
    );
  }

  const photoThumbs = photoSrcs.length > 0 && (
    <div className="flex flex-wrap gap-2">
      {photoSrcs.map((src, i) => (
        <div key={src || i} className="group relative">
          <img src={src} alt={files[i]?.name ?? ''} className="size-20 rounded-xl object-cover" />
          <button
            onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}
            aria-label={`Remove ${files[i]?.name ?? 'photo'}`}
            className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-ink text-canvas"
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );

  const linkPreview = preview && (
    <div className="flex gap-3 overflow-hidden rounded-2xl border border-line bg-surface-2/50 p-2.5" aria-live="polite">
      {preview.loading ? (
        <div className="flex items-center gap-2 px-1 py-2 text-sm text-ink-3">
          <Loader2 className="size-4 animate-spin" />
          Loading a preview…
        </div>
      ) : preview.error || !preview.data ? (
        <div className="px-1 py-1.5 text-sm text-ink-3">Couldn’t load a preview — the link will still be saved</div>
      ) : (
        <>
          {preview.data.image ? (
            <img
              src={preview.data.image}
              alt=""
              className={cn('shrink-0 rounded-lg object-cover', kind === 'product' ? 'size-20 bg-white' : 'h-[72px] w-24')}
            />
          ) : (
            <span className="flex h-[72px] w-24 shrink-0 items-center justify-center rounded-lg bg-surface text-ink-3">
              <Globe className="size-6" />
            </span>
          )}
          <div className="min-w-0 py-0.5">
            {kind === 'product' && found ? (
              <div className="flex items-center gap-1 text-xs text-accent">
                <Sparkles className="size-3" />
                Found the product
              </div>
            ) : (
              <div className="text-xs text-ink-3">{preview.data.siteName ?? domain(preview.data.url)}</div>
            )}
            <div className="mt-0.5 line-clamp-1 text-sm font-semibold text-ink">{preview.data.title ?? domain(preview.data.url)}</div>
            <div className="mt-0.5 line-clamp-2 text-xs text-ink-2">
              {kind === 'product' && found ? (preview.data.siteName ?? domain(preview.data.url)) : preview.data.description}
            </div>
          </div>
        </>
      )}
    </div>
  );

  return (
    <Dialog
      open={open}
      onClose={close}
      title="New memory"
      description="AI will add a description, tags, and a category"
      footer={
        <>
          {formError && (
            <p role="alert" className="mr-auto line-clamp-2 text-sm text-danger">
              {formError}
            </p>
          )}
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!canSave}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-5 gap-1 rounded-2xl bg-surface-2 p-1.5" role="tablist" aria-label="Type of memory">
        {tabs.map((t) => (
          <button
            key={t.kind}
            role="tab"
            aria-selected={kind === t.kind}
            onClick={() => {
              setKind(t.kind);
              setFormError(null);
              if (t.kind === 'product' && !todo) setTodo({ verb: 'buy' });
              if (t.kind === 'file') setFiles((f) => f.slice(0, 1));
              else setFiles((f) => f.filter(isPhoto));
            }}
            className={cn(
              'flex flex-col items-center gap-1 rounded-xl py-2.5 text-xs font-medium transition-all [&_svg]:size-5',
              kind === t.kind ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
            )}
          >
            <t.icon className={cn(kind === t.kind && kindMeta[t.kind].fg)} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-4">
        {kind === 'note' && (
          <>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              aria-label="Title"
              className="w-full bg-transparent font-display text-2xl font-semibold text-ink placeholder:text-ink-3/60 focus:outline-none"
            />
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="Note"
              placeholder="Write down a thought, plan, or memory…"
              className="min-h-[160px] text-[15px]"
            />
          </>
        )}

        {kind === 'link' && (
          <>
            <div>
              <Label>Page URL</Label>
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" icon={<Globe />} aria-label="Page URL" />
            </div>
            {linkPreview}
          </>
        )}

        {kind === 'product' && (
          <>
            <div>
              <Label>Product link</Label>
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" icon={<Globe />} aria-label="Product link" />
            </div>
            {linkPreview}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Price</Label>
                <Input
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  aria-label="Price"
                  icon={found?.currency ? <span className="text-xs font-medium">{found.currency}</span> : undefined}
                  inputMode="decimal"
                />
              </div>
              <div>
                <Label>Store</Label>
                <Input value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store" />
              </div>
            </div>
            <div>
              <input
                ref={fileInput}
                type="file"
                hidden
                multiple
                accept={IMAGE_ACCEPT}
                aria-label="Choose product photos"
                onChange={(e) => {
                  pickFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                onClick={() => fileInput.current?.click()}
                className="flex w-full items-center gap-2 rounded-2xl border border-dashed border-line-strong px-3 py-2.5 text-left text-sm text-ink-2 transition-colors hover:border-accent hover:bg-accent-soft/40"
              >
                <ImagePlus className="size-4 shrink-0 text-ink-3" />
                No link? Add a photo of the product or its price tag — AI will read it
              </button>
            </div>
            {photoThumbs}
          </>
        )}

        {(kind === 'image' || kind === 'file') && (
          <>
            <input
              ref={fileInput}
              type="file"
              hidden
              multiple={kind === 'image'}
              accept={kind === 'image' ? IMAGE_ACCEPT : FILE_ACCEPT}
              aria-label={kind === 'image' ? 'Choose photos' : 'Choose a file'}
              onChange={(e) => {
                pickFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pickFiles(e.dataTransfer.files);
              }}
              className={cn(
                'flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface-2/40 px-6 py-8 text-center transition-colors hover:border-accent hover:bg-accent-soft/40',
                dragging && 'border-accent bg-accent-soft/40'
              )}
            >
              <UploadCloud className="size-8 text-ink-3" />
              <span className="text-sm font-medium text-ink">
                {kind === 'image' ? 'Drop photos or click to choose' : 'Drop a PDF, DOCX, or TXT'}
              </span>
              <span className="text-xs text-ink-3">
                {kind === 'image' ? 'JPG, PNG, HEIC, WebP · AI will read any text and describe the photo' : 'Up to 50 MB · text will be extracted for search'}
              </span>
            </button>
            {kind === 'image' && photoThumbs}
            {kind === 'file' && files[0] && (
              <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/50 p-2.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-kind-file-soft text-kind-file">
                  <FileText className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-ink">{files[0].name}</div>
                  <div className="text-xs text-ink-3">{fileSize(files[0].size)}</div>
                </div>
                <button
                  onClick={() => setFiles([])}
                  aria-label={`Remove ${files[0].name}`}
                  className="flex size-7 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink"
                >
                  <X className="size-4" />
                </button>
              </div>
            )}
          </>
        )}

        <div>
          <Label hint="optional">Why does it matter?</Label>
          <Textarea
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            aria-label="Why does it matter?"
            placeholder="Context helps AI — and you — find it later: “Sasha recommended it”, “for the May trip”…"
            className="min-h-[72px]"
          />
        </div>

        {/* To-do: verb, deadline, who it's for */}
        <div>
          <Label hint="shows up in To-do and the calendar">To-do</Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {todo ? (
              <>
                <Popover
                  align="left"
                  side="top"
                  className="min-w-[200px] p-1.5"
                  trigger={({ toggle }) => {
                    const Icon = todoMeta[todo.verb].icon;
                    return (
                      <button
                        onClick={toggle}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 text-[13px] font-medium text-accent [&_svg]:size-3.5"
                      >
                        <Icon />
                        {todoMeta[todo.verb].todo}
                        <ChevronDown />
                      </button>
                    );
                  }}
                >
                  {(close) => (
                    <>
                      {todoVerbs.map((v) => {
                        const Icon = todoMeta[v].icon;
                        return (
                          <MenuItem
                            key={v}
                            icon={<Icon />}
                            onClick={() => {
                              setTodo({ ...todo, verb: v });
                              close();
                            }}
                          >
                            {todoMeta[v].todo}
                          </MenuItem>
                        );
                      })}
                      <MenuItem icon={<X />} danger onClick={() => setTodo(null)}>
                        Not a to-do
                      </MenuItem>
                    </>
                  )}
                </Popover>
                <DuePicker value={todo.due} onChange={(due) => setTodo({ ...todo, due })} side="top" />
              </>
            ) : (
              <button
                onClick={() =>
                  setTodo({
                    verb: suggestVerb({
                      kind,
                      url: preview?.data?.url ?? url,
                      title: preview?.data?.title || title,
                      siteName: preview?.data?.siteName,
                      tags,
                    }),
                  })
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 text-[13px] font-medium text-ink-3 transition-colors hover:border-accent hover:text-accent"
              >
                <span className="size-3.5 rounded-full border-2 border-current" />
                Make it a to-do
              </button>
            )}
            <ContactChips
              people={contactsByIds(contacts, forIds)}
              onRemove={(id) => setForIds((x) => x.filter((y) => y !== id))}
              onAdd={() => setContactPicker(true)}
              addLabel={forIds.length ? 'Add' : 'For someone'}
            />
          </div>
        </div>

        <div>
          <Label>Collections</Label>
          <div className="flex flex-wrap gap-1.5">
            {collections.map((c) => {
              const on = picked.includes(c.id);
              return (
                <button
                  key={c.id}
                  aria-pressed={on}
                  onClick={() => setPicked((p) => (on ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-all',
                    on ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink-2 hover:border-line-strong'
                  )}
                >
                  <span>{c.emoji}</span>
                  {c.name}
                  {on && <Check className="size-3.5" />}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <Label hint="AI will suggest more">Tags</Label>
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line px-2 py-1.5 focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent/10">
            {tags.map((t) => (
              <Tag key={t} size="sm" onRemove={() => setTags((x) => x.filter((y) => y !== t))}>
                {t}
              </Tag>
            ))}
            <input
              value={tagDraft}
              aria-label="Add a tag"
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ',') && tagDraft.trim()) {
                  e.preventDefault();
                  setTags((x) => [...new Set([...x, tagDraft.trim().toLowerCase()])]);
                  setTagDraft('');
                }
              }}
              onBlur={() => {
                if (tagDraft.trim()) setTags((x) => [...new Set([...x, tagDraft.trim().toLowerCase()])]);
                setTagDraft('');
              }}
              placeholder={tags.length ? '' : 'Type a tag and press Enter'}
              className="h-7 min-w-[120px] flex-1 bg-transparent px-1 text-sm text-ink placeholder:text-ink-3 focus:outline-none"
            />
          </div>
        </div>
      </div>
      <ContactPicker
        open={contactPicker}
        onClose={() => setContactPicker(false)}
        contacts={contacts}
        initial={forIds}
        onDone={setForIds}
      />
    </Dialog>
  );
}
