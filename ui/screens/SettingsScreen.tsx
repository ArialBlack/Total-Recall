'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  Copy,
  Database,
  KeyRound,
  Laptop,
  LogOut,
  Moon,
  Palette,
  Plus,
  Puzzle,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Sun,
  User as UserIcon,
  Mail,
  Monitor,
} from 'lucide-react';
import { AppFrame, type AppData } from '../layout/AppFrame';
import { useAppActions } from '../layout/AppActions';
import { Page, PageHeader, saveTheme, useThemeChoice, type ThemeChoice } from '../layout/AppShell';
import type { NavKey } from '../layout/AppShell';
import { Avatar, Badge, Segmented } from '../primitives/Display';
import { Button } from '../primitives/Button';
import { Input, Label, Switch, Textarea } from '../primitives/Field';
import { Dialog } from '../primitives/Overlay';
import { cn } from '../lib/cn';
import { formatLong, formatRelative } from '../lib/format';
import { useResetOn } from '../lib/hooks';
import type {
  AiStatus,
  AiSwitches,
  ApiTokenItem,
  FeedView,
  InstructionKey,
  NewApiToken,
  Profile,
  TelegramLinkCode,
  TelegramStatus,
  UserSettings,
} from '../types';

type Section = 'profile' | 'appearance' | 'ai' | 'integrations' | 'data' | 'account';

const sections: { key: Section; label: string; icon: typeof UserIcon }[] = [
  { key: 'profile', label: 'Profile', icon: UserIcon },
  { key: 'appearance', label: 'Appearance', icon: Palette },
  { key: 'ai', label: 'AI assistant', icon: Bot },
  { key: 'integrations', label: 'Integrations', icon: Puzzle },
  { key: 'data', label: 'Your data', icon: Database },
  { key: 'account', label: 'Account', icon: ShieldAlert },
];

export interface SettingsScreenProps {
  data: AppData;
  /** Saved settings (the app); Storybook shows a demo */
  settings?: UserSettings;
  /** The search index (the app); Storybook shows a demo */
  aiStatus?: AiStatus;
  /** The Telegram bot (the app); Storybook shows a demo */
  telegram?: TelegramStatus;
  /** Storybook: the card with a code open */
  telegramCode?: TelegramLinkCode;
  /** Active personal API tokens (the app); Storybook shows a demo */
  tokens?: ApiTokenItem[];
  /** How the user signs in (the app); Storybook makes one from `data.user` */
  profile?: Profile;
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
}

function Card({ id, title, description, children }: { id: Section; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={`settings-${id}`} className="scroll-mt-24 rounded-3xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <h2 className="font-display text-xl font-semibold text-ink">{title}</h2>
      {description && <p className="mt-1 text-sm text-ink-3">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Row({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line py-3.5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="text-sm font-medium text-ink">{title}</div>
        {description && <div className="mt-0.5 text-[13px] text-ink-3">{description}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Polls of the progress without a change before it stops (a minute): the rest couldn't be indexed now */
const REINDEX_STALL_POLLS = 30;

/** "Reindex everything": every memory through AI again; while the queue works, its progress */
function ReindexRow({ initial }: { initial?: AiStatus }) {
  const { settings, reportError } = useAppActions();
  const [status, setStatus] = useState(initial);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running || !settings) return;
    let last = -1;
    let stalled = 0;
    const timer = setInterval(async () => {
      const s = await settings.aiStatus().catch(() => null);
      if (!s) return;
      setStatus(s);
      stalled = s.indexed === last ? stalled + 1 : 0;
      last = s.indexed;
      if (s.indexed >= s.total || stalled >= REINDEX_STALL_POLLS) setRunning(false);
    }, 2000);
    return () => clearInterval(timer);
  }, [running, settings]);

  const run = async () => {
    if (!settings) return;
    setRunning(true);
    try {
      setStatus(await settings.reindex());
    } catch (e) {
      setRunning(false);
      reportError?.(e instanceof Error ? e.message : 'Couldn’t start reindexing');
    }
  };

  const share = status && status.total ? Math.round((status.indexed / status.total) * 100) : 0;
  return (
    <Row
      title="Reindex everything"
      description={
        !status ? (
          'Refresh semantic search for all 107 memories'
        ) : !status.enabled ? (
          'Search by meaning isn’t set up on this server'
        ) : (
          <>
            <span aria-live="polite">
              {status.indexed} of {status.total} {status.total === 1 ? 'memory is' : 'memories are'} in the search index
              {running && ' — indexing…'}
            </span>
            {running && (
              <span
                role="progressbar"
                aria-label="Reindexing"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={share}
                className="mt-2 block h-1.5 w-48 max-w-full overflow-hidden rounded-full bg-surface-2"
              >
                <span className="block h-full rounded-full bg-accent transition-all" style={{ width: `${share}%` }} />
              </span>
            )}
          </>
        )
      }
    >
      <Button
        size="sm"
        variant="secondary"
        icon={<RefreshCw className={cn('size-4', running && 'animate-spin')} />}
        onClick={run}
        disabled={running || (status && !status.enabled)}
      >
        {running ? 'Indexing' : 'Run'}
      </Button>
    </Row>
  );
}

function ThemeOption({
  label,
  icon,
  active,
  onClick,
  variant,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  onClick: () => void;
  variant: 'light' | 'dark' | 'system';
}) {
  const preview = (dark: boolean) => (
    <div className={cn('flex h-full gap-1.5 p-2', dark ? 'bg-[#12110f]' : 'bg-[#f8f6f2]')}>
      <div className={cn('w-1/4 rounded-md', dark ? 'bg-[#1b1917]' : 'bg-white')} />
      <div className="flex flex-1 flex-col gap-1.5">
        <div className="h-2 w-2/3 rounded-full bg-accent" />
        <div className="grid flex-1 grid-cols-2 gap-1.5">
          <div className={cn('rounded-md', dark ? 'bg-[#24211e]' : 'bg-white shadow-sm')} />
          <div className={cn('rounded-md', dark ? 'bg-[#24211e]' : 'bg-white shadow-sm')} />
        </div>
      </div>
    </div>
  );
  return (
    <button onClick={onClick} aria-pressed={active} className="group text-left">
      <div
        className={cn(
          'h-24 overflow-hidden rounded-2xl border-2 transition-all',
          active ? 'border-accent ring-4 ring-accent/15' : 'border-line group-hover:border-line-strong'
        )}
      >
        {variant === 'system' ? (
          <div className="flex h-full">
            <div className="w-1/2 overflow-hidden">{preview(false)}</div>
            <div className="w-1/2 overflow-hidden">{preview(true)}</div>
          </div>
        ) : (
          preview(variant === 'dark')
        )}
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm font-medium text-ink [&_svg]:size-4 [&_svg]:text-ink-3">
        {icon}
        {label}
        {active && <Check className="ml-auto !text-accent" />}
      </div>
    </button>
  );
}

const instructions: { key: InstructionKey; label: string; hint: string }[] = [
  { key: 'tagging', label: 'Tags', hint: 'How to pick tags' },
  { key: 'categorization', label: 'Categories', hint: 'How to sort into categories' },
  { key: 'vision', label: 'Photos & screenshots', hint: 'What to describe in images' },
  { key: 'url', label: 'Links', hint: 'How to summarize articles' },
  { key: 'file', label: 'Documents', hint: 'What to extract from PDF and DOCX' },
  { key: 'text', label: 'Notes', hint: 'How to enrich text notes' },
];

/** Storybook: no saved settings — a demo with two instructions set */
const DEMO_SETTINGS: UserSettings = {
  ai: { summary: true, tags: true, category: true, ocr: true, web: true },
  instructions: {
    tagging: 'Use short lowercase tags in English. No more than 5.',
    vision: 'Always transcribe text on screenshots verbatim.',
  },
};

/** One instruction: edit, save, reset to the default */
function InstructionRow({
  item,
  saved,
  open,
  onToggle,
  onSave,
}: {
  item: (typeof instructions)[number];
  saved: string;
  open: boolean;
  onToggle: () => void;
  onSave: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const save = async (text: string) => {
    setBusy(true);
    try {
      await onSave(text);
      setDraft(text);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2">
        <span className="flex-1">
          <span className="text-sm font-medium text-ink">{item.label}</span>
          <span className="ml-2 text-[13px] text-ink-3">{item.hint}</span>
        </span>
        {saved && !open && <Badge tone="accent">Set</Badge>}
        <ChevronDown className={cn('size-4 text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="animate-fade-in px-4 pb-4">
          <Textarea
            aria-label={`Instructions: ${item.label}`}
            value={draft}
            maxLength={2000}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="For example: “Write tags in English, skip words like ‘article’ and ‘link’”"
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={busy || (!saved && !draft)} onClick={() => save('')}>
              Reset
            </Button>
            <Button size="sm" disabled={busy || draft.trim() === saved} onClick={() => save(draft.trim())}>
              Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "K7P2QX9M" → "K7P2-QX9M" (the bot accepts it with or without the dash) */
const showCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/**
 * The Telegram bot: Connect → a one-time code (or the t.me link that sends it) → the card polls
 * until the bot has linked the chat → who is linked and how many memories came from Telegram.
 */
function TelegramCard({ initial, initialCode }: { initial: TelegramStatus; initialCode?: TelegramLinkCode }) {
  const { telegram, reportError } = useAppActions();
  const [status, setStatus] = useState(initial);
  const [code, setCode] = useState<TelegramLinkCode | null>(initialCode ?? null);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const secondsLeft = code ? Math.max(0, Math.round((new Date(code.expiresAt).getTime() - now) / 1000)) : 0;

  // While a code is shown: the countdown, and a look every 3 s whether the bot has linked the chat
  useEffect(() => {
    if (!code) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(async () => {
      const s = await telegram?.status().catch(() => null);
      if (s?.linked) {
        setStatus(s);
        setCode(null);
      }
    }, 3000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [code, telegram]);

  const connect = async () => {
    setBusy(true);
    setCopied(false);
    try {
      setCode(
        telegram
          ? await telegram.createCode()
          : { code: 'K7P2QX9M', expiresAt: new Date(Date.now() + 600_000).toISOString(), bot: status.bot ?? 'TotalRecallBot', link: '#' }
      );
      setNow(Date.now());
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Couldn’t make a code');
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    setBusy(true);
    try {
      await telegram?.unlink();
      setStatus({ enabled: status.enabled, bot: status.bot, linked: false });
      setConfirmUnlink(false);
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Couldn’t disconnect');
    } finally {
      setBusy(false);
    }
  };

  const linked = status.linked ? status : null;
  const who = linked && (linked.username ? `@${linked.username}` : linked.firstName || 'Your Telegram');

  return (
    <div role="group" aria-label="Telegram bot" className="rounded-2xl border border-line p-4">
      <div className="flex items-start gap-3.5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#2AABEE] text-white">
          <Send className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold text-ink">Telegram bot</span>
            {linked && <Badge tone="success">Connected</Badge>}
          </div>
          <p className="mt-0.5 text-[13px] leading-5 text-ink-3">
            {status.enabled || linked
              ? 'Send links, photos, albums, files and thoughts to the bot — they show up in your feed right away.'
              : 'The Telegram bot isn’t set up on this server.'}
          </p>
        </div>
      </div>

      {!linked && !code && status.enabled && (
        <Button className="mt-4" variant="outline" loading={busy} onClick={connect}>
          Connect
        </Button>
      )}

      {!linked && code && (
        <div className="mt-4 rounded-2xl bg-surface-2 p-4">
          {secondsLeft > 0 ? (
            <>
              <ol className="space-y-1.5 text-[13px] text-ink-2">
                <li>
                  1. Open{' '}
                  <a className="font-medium text-accent hover:underline" href={code.link} target="_blank" rel="noreferrer">
                    @{code.bot}
                  </a>{' '}
                  and press Start — the code goes with it
                </li>
                <li>
                  2. Or send it <span className="font-mono">/start</span> with this code:
                </li>
              </ol>
              <div className="mt-3 flex items-center gap-2">
                <div
                  aria-label="Link code"
                  className="flex flex-1 justify-center gap-1.5 rounded-xl border border-line bg-surface py-3 font-mono text-2xl font-semibold tracking-[0.25em] text-ink"
                >
                  {showCode(code.code)}
                </div>
                <Button
                  variant="outline"
                  className="h-[58px]"
                  icon={copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
                  onClick={() => {
                    navigator.clipboard?.writeText(`/start ${code.code}`).catch(() => undefined);
                    setCopied(true);
                  }}
                >
                  <span className="max-sm:hidden">{copied ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-ink-3">
                <span aria-live="polite">
                  Waiting for the bot · code expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
                </span>
                <button className="font-medium text-ink-2 hover:text-ink" onClick={() => setCode(null)}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-3 text-[13px] text-ink-2">
              <span>The code has expired.</span>
              <Button size="sm" variant="outline" loading={busy} onClick={connect}>
                New code
              </Button>
            </div>
          )}
        </div>
      )}

      {linked && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface-2 px-4 py-3">
          <div className="text-[13px] text-ink-2">
            <span className="font-medium text-ink">{who}</span> · connected {formatLong(linked.linkedAt)} · {linked.memories}{' '}
            {linked.memories === 1 ? 'memory' : 'memories'} from Telegram
          </div>
          <Button size="sm" variant="danger" onClick={() => setConfirmUnlink(true)}>
            Disconnect
          </Button>
        </div>
      )}

      <Dialog
        open={confirmUnlink}
        onClose={() => setConfirmUnlink(false)}
        size="sm"
        title="Disconnect Telegram?"
        description="The bot stops saving your messages. Memories saved from Telegram stay."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmUnlink(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={unlink}>
              Disconnect
            </Button>
          </>
        }
      >
        <span />
      </Dialog>
    </div>
  );
}

const DEMO_TOKENS: ApiTokenItem[] = [
  { id: 't1', name: 'Chrome extension', prefix: 'tr_Kx81Qa', createdAt: '2026-11-02T10:00:00Z', lastUsedAt: '2026-12-15T18:20:00Z' },
  { id: 't3', name: 'Android · Pixel 8', prefix: 'tr_8fQe2L', client: 'android', createdAt: '2026-12-16T09:00:00Z', lastUsedAt: '2026-12-16T21:10:00Z' },
  { id: 't4', name: 'Claude', prefix: 'tr_Qm4zT1', oauth: true, createdAt: '2026-12-18T09:00:00Z', lastUsedAt: '2026-12-18T09:05:00Z' },
  { id: 't2', name: 'Backup script', prefix: 'tr_p0ZmW3', createdAt: '2026-10-11T08:00:00Z' },
];

const EXTENSION_TOKEN_NAME = 'Chrome extension';
const CLAUDE_TOKEN_NAME = 'Claude (MCP)';

type RevealFor = 'extension' | 'claude' | 'token';

/** The page's address never changes: nothing to subscribe to */
const noSubscribe = () => () => undefined;

/** The command that connects Claude Code to this server's MCP endpoint */
const claudeCommand = (server: string, token: string) =>
  `claude mcp add --transport http total-recall ${server}/api/mcp --header "Authorization: Bearer ${token}"`;

const DEMO_TELEGRAM: TelegramStatus = {
  enabled: true,
  bot: 'TotalRecallBot',
  linked: true,
  username: 'alex_m',
  linkedAt: '2026-02-15T10:00:00Z',
  memories: 46,
};

/** Shown once after a token is made: copy it now */
function TokenReveal({ token, kind, onClose }: { token: NewApiToken | null; kind: RevealFor; onClose: () => void }) {
  const [copied, setCopied] = useState<'token' | 'server' | 'command' | null>(null);
  const server = typeof window === 'undefined' ? '' : window.location.origin;
  const forExtension = kind === 'extension';
  const copy = (what: 'token' | 'server' | 'command', text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(what);
  };
  const copyIcon = (what: 'token' | 'server' | 'command') => (copied === what ? <Check className="size-4 text-success" /> : <Copy className="size-4" />);
  return (
    <Dialog
      open={!!token}
      onClose={onClose}
      title={forExtension ? 'Connect the extension' : kind === 'claude' ? 'Connect Claude' : 'Your new token'}
      description="Copy the token now — it won’t be shown again. Anyone with it can read and add your memories."
      footer={<Button onClick={onClose}>Done</Button>}
    >
      {token && (
        <div className="space-y-4">
          {kind === 'claude' && server && (
            <div>
              <p className="mb-2 text-[13px] text-ink-2">Run this in a terminal — Claude Code can then search and organize your memories:</p>
              <div className="flex items-start gap-2">
                <code data-testid="claude-command" className="min-w-0 flex-1 break-all rounded-xl border border-line bg-surface-2 px-3 py-2.5 font-mono text-[13px] text-ink">
                  {claudeCommand(server, token.token)}
                </code>
                <Button variant="outline" aria-label="Copy command" icon={copyIcon('command')} onClick={() => copy('command', claudeCommand(server, token.token))} />
              </div>
              <p className="mt-2 text-xs text-ink-3">
                Other MCP clients: the server is <span className="font-mono">{server}/api/mcp</span> (Streamable HTTP), the token goes in the Authorization header.
              </p>
            </div>
          )}
          {forExtension && (
            <ol className="space-y-1.5 text-[13px] text-ink-2">
              <li>1. Open the extension’s options (right-click its icon → Options)</li>
              <li>2. Paste the server address and the token, then press “Check connection”</li>
            </ol>
          )}
          {forExtension && server && (
            <div>
              <Label>Server address</Label>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-xl border border-line bg-surface-2 px-3 py-2.5 font-mono text-[13px] text-ink">
                  {server}
                </code>
                <Button variant="outline" aria-label="Copy server address" icon={copyIcon('server')} onClick={() => copy('server', server)} />
              </div>
            </div>
          )}
          <div>
            <Label>Token</Label>
            <div className="flex items-center gap-2">
              <code data-testid="new-token" className="min-w-0 flex-1 break-all rounded-xl border border-line bg-surface-2 px-3 py-2.5 font-mono text-[13px] text-ink">
                {token.token}
              </code>
              <Button variant="outline" aria-label="Copy token" icon={copyIcon('token')} onClick={() => copy('token', token.token)} />
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** The browser extension card and the list of personal API tokens */
function ExtensionAndTokens({ initial }: { initial: ApiTokenItem[] }) {
  const { settings, reportError } = useAppActions();
  const [tokens, setTokens] = useState(initial);
  const [revealed, setRevealed] = useState<NewApiToken | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<ApiTokenItem | null>(null);

  const create = async (tokenName: string) => {
    setBusy(true);
    try {
      const made: NewApiToken = settings
        ? await settings.createToken(tokenName)
        : (() => {
            const token = `tr_demo${Math.random().toString(36).slice(2)}`;
            return { token, item: { id: token, name: tokenName, prefix: token.slice(0, 9), createdAt: new Date().toISOString() } };
          })();
      setTokens((list) => [made.item, ...list]);
      setNaming(false);
      setName('');
      setRevealed(made);
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Couldn’t create the token');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (t: ApiTokenItem) => {
    setBusy(true);
    try {
      await settings?.revokeToken(t.id);
      setTokens((list) => list.filter((x) => x.id !== t.id));
      setRevoking(null);
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Couldn’t revoke the token');
    } finally {
      setBusy(false);
    }
  };

  const extension = tokens.find((t) => t.name === EXTENSION_TOKEN_NAME);
  const claude = tokens.find((t) => t.name === CLAUDE_TOKEN_NAME);
  const claudeConnected = tokens.some((t) => (t.name === CLAUDE_TOKEN_NAME || t.oauth) && t.lastUsedAt);
  // Known only in the browser: set after hydration so server and client render the same
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => '');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const revealFor: RevealFor =
    revealed?.item.name === EXTENSION_TOKEN_NAME ? 'extension' : revealed?.item.name === CLAUDE_TOKEN_NAME ? 'claude' : 'token';

  return (
    <>
      <div role="group" aria-label="Browser extension" className="flex items-center gap-3.5 rounded-2xl border border-line p-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <Laptop className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold text-ink">Browser extension</span>
            {extension?.lastUsedAt && <Badge tone="success">Connected</Badge>}
          </div>
          <p className="mt-0.5 text-[13px] text-ink-3">Save a page, selected text or a tweet in one click</p>
        </div>
        <Button size="sm" variant="outline" loading={busy && !naming && !revoking} onClick={() => create(EXTENSION_TOKEN_NAME)}>
          {extension ? 'New token' : 'Connect'}
        </Button>
      </div>

      <div role="group" aria-label="Claude" className="rounded-2xl border border-line p-4">
        <div className="flex items-center gap-3.5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
            <Sparkles className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold text-ink">Claude</span>
              {claudeConnected && <Badge tone="success">Connected</Badge>}
            </div>
            <p className="mt-0.5 text-[13px] text-ink-3">Search, edit and reorganize your memories in chats with Claude (MCP)</p>
          </div>
          <Button size="sm" variant="outline" loading={busy && !naming && !revoking} onClick={() => create(CLAUDE_TOKEN_NAME)}>
            {claude ? 'New token' : 'Connect'}
          </Button>
        </div>
        {origin && (
          <div className="mt-3 border-t border-line pt-3">
            <p className="text-[13px] text-ink-2">
              <span className="font-medium text-ink">claude.ai and Claude Desktop:</span> Settings → Connectors → Add custom connector, with this URL. You’ll be
              asked to allow access here.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code data-testid="connector-url" className="min-w-0 flex-1 truncate rounded-xl border border-line bg-surface-2 px-3 py-2 font-mono text-[13px] text-ink">
                {origin}/api/mcp
              </code>
              <Button
                variant="outline"
                size="sm"
                aria-label="Copy connector URL"
                icon={copiedUrl ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
                onClick={() => {
                  navigator.clipboard?.writeText(`${origin}/api/mcp`).catch(() => undefined);
                  setCopiedUrl(true);
                }}
              />
            </div>
            <p className="mt-2 text-xs text-ink-3">
              Claude Code: <span className="font-mono">claude mcp add --transport http --scope user total-recall {origin}/api/mcp</span>, then{' '}
              <span className="font-mono">/mcp</span> → Authenticate. Or press Connect for a command with its own token.
            </p>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-line p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <KeyRound className="size-4 text-ink-3" /> API tokens
            </div>
            <p className="mt-0.5 text-[13px] text-ink-3">For the extension, the Android app, Claude and your own scripts. A token acts as you — keep it secret.</p>
          </div>
          <Button size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => setNaming(true)}>
            New token
          </Button>
        </div>
        {tokens.length > 0 && (
          <ul aria-label="API tokens" className="mt-3 divide-y divide-line">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
                    {t.client === 'android' && <Smartphone aria-label="Phone" className="size-3.5 shrink-0 text-ink-3" />}
                    {t.oauth && <Sparkles aria-label="Connected app" className="size-3.5 shrink-0 text-ink-3" />}
                    <span className="truncate">{t.name}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-ink-3">
                    <span className="font-mono">{t.prefix}…</span> · created {formatRelative(t.createdAt)} ·{' '}
                    {t.lastUsedAt ? `last used ${formatRelative(t.lastUsedAt)}` : 'never used'}
                  </div>
                </div>
                <Button size="sm" variant="ghost" aria-label={`Revoke ${t.name}`} onClick={() => setRevoking(t)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <TokenReveal token={revealed} kind={revealFor} onClose={() => setRevealed(null)} />

      <Dialog
        open={naming}
        onClose={() => setNaming(false)}
        size="sm"
        title="New API token"
        footer={
          <>
            <Button variant="ghost" onClick={() => setNaming(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-token-form" loading={busy} disabled={!name.trim()}>
              Create
            </Button>
          </>
        }
      >
        <form
          id="new-token-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void create(name.trim());
          }}
        >
          <Label htmlFor="token-name">Name</Label>
          <Input id="token-name" autoFocus maxLength={60} placeholder="e.g. Backup script" value={name} onChange={(e) => setName(e.target.value)} />
        </form>
      </Dialog>

      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        size="sm"
        title={`Revoke “${revoking?.name ?? ''}”?`}
        description="Whatever uses this token stops working at once."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={() => revoking && revoke(revoking)}>
              Revoke
            </Button>
          </>
        }
      >
        <span />
      </Dialog>
    </>
  );
}

/** A field's error under it */
const FieldError = ({ children }: { children?: ReactNode }) =>
  children ? <p role="alert" className="mt-1.5 text-[13px] text-danger">{children}</p> : null;

/** "Change password" (or "Set a password" for an account from Google) */
function PasswordDialog({ open, hasPassword, onClose, onDone }: { open: boolean; hasPassword: boolean; onClose: () => void; onDone: () => void }) {
  const { account } = useAppActions();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  // Each opening starts with empty fields
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setCurrent('');
      setPassword('');
      setConfirm('');
      setError(undefined);
    }
  }

  const submit = async () => {
    if (password !== confirm) return setError('The two new passwords differ');
    setBusy(true);
    setError(undefined);
    try {
      await account?.changePassword({ ...(hasPassword && { current }), password });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t change the password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={hasPassword ? 'Change password' : 'Set a password'}
      description="At least 8 characters. Other devices will be signed out."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="password-form" loading={busy} disabled={!password || !confirm || (hasPassword && !current)}>
            Save password
          </Button>
        </>
      }
    >
      <form
        id="password-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {hasPassword && (
          <div>
            <Label htmlFor="current-password">Current password</Label>
            <Input id="current-password" type="password" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
        )}
        <div>
          <Label htmlFor="new-password">New password</Label>
          <Input id="new-password" type="password" autoComplete="new-password" autoFocus={!hasPassword} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="confirm-password">Repeat the new password</Label>
          <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <FieldError>{error}</FieldError>
        </div>
      </form>
    </Dialog>
  );
}

/** Name, picture, email and the password */
function ProfileCard({ initial }: { initial: Profile }) {
  const { account, reportError } = useAppActions();
  const [profile, setProfile] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [nameError, setNameError] = useState<string>();
  const [busy, setBusy] = useState<'name' | 'avatar' | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);

  const run = async (what: 'name' | 'avatar', job: () => Promise<Profile | undefined>, fallback: string) => {
    setBusy(what);
    setNotice(undefined);
    try {
      const p = await job();
      if (p) setProfile(p);
      return p;
    } catch (e) {
      const message = e instanceof Error ? e.message : fallback;
      if (what === 'name') setNameError(message);
      else reportError?.(message);
    } finally {
      setBusy(null);
    }
  };

  const saveName = async () => {
    setNameError(undefined);
    const p = await run('name', async () => account?.updateProfile({ name: name.trim() }) ?? { ...profile, name: name.trim() }, 'Couldn’t save the name');
    if (p) {
      setName(p.name);
      setNotice('Name saved.');
    }
  };

  const upload = (file: File | undefined) => {
    if (!file) return;
    void run('avatar', async () => account?.uploadAvatar(file) ?? { ...profile, avatar: URL.createObjectURL(file) }, 'Couldn’t upload the picture');
  };

  const dirty = name.trim() !== profile.name && !!name.trim();

  return (
    <Card id="profile" title="Profile">
      <div className="flex items-center gap-4">
        <Avatar name={profile.name || profile.email} src={profile.avatar} size={64} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" loading={busy === 'avatar'} onClick={() => fileRef.current?.click()}>
            {profile.avatar ? 'Change photo' : 'Upload photo'}
          </Button>
          {profile.avatar && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy === 'avatar'}
              onClick={() => void run('avatar', async () => account?.removeAvatar() ?? { ...profile, avatar: undefined }, 'Couldn’t remove the picture')}
            >
              Remove
            </Button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif"
            aria-label="Profile photo"
            className="hidden"
            onChange={(e) => {
              upload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </div>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty) void saveName();
        }}
      >
        <div>
          <Label htmlFor="profile-name">Name</Label>
          <div className="flex gap-2">
            <Input id="profile-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            {dirty && (
              <Button type="submit" variant="secondary" loading={busy === 'name'}>
                Save
              </Button>
            )}
          </div>
          <FieldError>{nameError}</FieldError>
        </div>
        <div>
          <Label
            htmlFor="profile-email"
            hint={
              profile.google && (
                <span className="inline-flex items-center gap-1 text-success">
                  <Check className="size-3" /> via Google
                </span>
              )
            }
          >
            Email
          </Label>
          <Input id="profile-email" value={profile.email} icon={<Mail />} disabled readOnly className="opacity-70" />
        </div>
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" icon={<KeyRound className="size-4" />} onClick={() => setPasswordOpen(true)}>
          {profile.hasPassword ? 'Change password' : 'Set a password'}
        </Button>
        {notice && (
          <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-success">
            <Check className="size-3.5" /> {notice}
          </span>
        )}
      </div>
      <PasswordDialog
        open={passwordOpen}
        hasPassword={profile.hasPassword}
        onClose={() => setPasswordOpen(false)}
        onDone={() => {
          setPasswordOpen(false);
          setProfile((p) => ({ ...p, hasPassword: true }));
          setNotice('Password changed. Other devices are signed out.');
        }}
      />
    </Card>
  );
}

/** "Delete account": type "delete" (and the password, when there is one) */
function DeleteAccountDialog({ open, hasPassword, onClose }: { open: boolean; hasPassword: boolean; onClose: () => void }) {
  const { account } = useAppActions();
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useResetOn(open, () => {
    if (!open) return;
    setConfirm('');
    setPassword('');
    setError(undefined);
  });

  const ready = confirm.trim().toLowerCase() === 'delete' && (!hasPassword || !!password);
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError(undefined);
    try {
      await account?.deleteAccount({ confirm: 'delete', ...(hasPassword && { password }) });
      if (!account) onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t delete the account');
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Delete account?"
      description="All your memories, files, collections and settings are deleted for good. This can’t be undone."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="delete-account-form" variant="danger" loading={busy} disabled={!ready}>
            Delete forever
          </Button>
        </>
      }
    >
      <form
        id="delete-account-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <Label htmlFor="confirm-delete">Type “delete” to confirm</Label>
          <Input id="confirm-delete" autoFocus autoComplete="off" placeholder="delete" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {hasPassword && (
          <div>
            <Label htmlFor="delete-password">Your password</Label>
            <Input id="delete-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        )}
        <FieldError>{error}</FieldError>
      </form>
    </Dialog>
  );
}


export function SettingsScreen({
  data,
  settings = DEMO_SETTINGS,
  aiStatus,
  telegram = DEMO_TELEGRAM,
  telegramCode,
  tokens = DEMO_TOKENS,
  profile,
  onNavigate,
  onOpenMemory,
}: SettingsScreenProps) {
  const { signOut, settings: settingsApi, reportError } = useAppActions();
  const me: Profile = profile ?? { ...data.user, hasPassword: true, google: false, mail: true };
  const [active, setActive] = useState<Section>('profile');
  const theme = useThemeChoice();
  const [openInstr, setOpenInstr] = useState<string | null>('tagging');
  const [ai, setAi] = useState<AiSwitches>(settings.ai);
  const [saved, setSaved] = useState(settings.instructions);

  const toggle = (k: keyof AiSwitches, v: boolean) => {
    setAi((s) => ({ ...s, [k]: v }));
    settingsApi?.update({ ai: { [k]: v } }).catch((e: unknown) => {
      setAi((s) => ({ ...s, [k]: !v }));
      reportError?.(e instanceof Error ? e.message : 'Could not save');
    });
  };
  const saveInstruction = async (k: InstructionKey, text: string) => {
    try {
      const s = settingsApi ? await settingsApi.update({ instructions: { [k]: text || null } }) : null;
      setSaved(s ? s.instructions : (old) => ({ ...old, [k]: text || undefined }));
    } catch (e) {
      reportError?.(e instanceof Error ? e.message : 'Could not save');
      throw e;
    }
  };
  const [feedView, setFeedView] = useState<FeedView>(settings.feedView ?? 'grid');
  const pickFeedView = (v: FeedView) => {
    const before = feedView;
    setFeedView(v);
    settingsApi?.update({ feedView: v }).catch((e: unknown) => {
      setFeedView(before);
      reportError?.(e instanceof Error ? e.message : 'Could not save');
    });
  };
  const [confirmDelete, setConfirmDelete] = useState(false);

  const applyTheme = (t: ThemeChoice) => {
    const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    saveTheme(t);
  };

  const jump = (s: Section) => {
    setActive(s);
    document.getElementById(`settings-${s}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <AppFrame data={data} active="settings" mobileTitle="Settings" onNavigate={onNavigate} onOpenMemory={onOpenMemory}>
      <Page>
        <div className="hidden lg:block">
          <PageHeader title="Settings" subtitle="Appearance, AI, integrations and your data" />
        </div>

        <div className="mt-0 flex gap-10 lg:mt-8">
          {/* Section navigation */}
          <nav className="sticky top-8 hidden h-fit w-52 shrink-0 space-y-0.5 lg:block">
            {sections.map((s) => (
              <button
                key={s.key}
                onClick={() => jump(s.key)}
                className={cn(
                  'flex h-9 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors [&_svg]:size-4',
                  active === s.key ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                )}
              >
                <s.icon className={cn(active === s.key ? 'text-accent' : 'text-ink-3')} />
                {s.label}
              </button>
            ))}
          </nav>

          <div className="min-w-0 max-w-2xl flex-1 space-y-5">
            {/* Profile */}
            <ProfileCard initial={me} />

            {/* Appearance */}
            <Card id="appearance" title="Appearance">
              <div className="grid grid-cols-3 gap-3">
                <ThemeOption variant="light" label="Light" icon={<Sun />} active={theme === 'light'} onClick={() => applyTheme('light')} />
                <ThemeOption variant="dark" label="Dark" icon={<Moon />} active={theme === 'dark'} onClick={() => applyTheme('dark')} />
                <ThemeOption variant="system" label="System" icon={<Monitor />} active={theme === 'system'} onClick={() => applyTheme('system')} />
              </div>
              <div className="mt-6">
                <Row title="Default feed view">
                  <Segmented
                    size="sm"
                    value={feedView}
                    onChange={pickFeedView}
                    options={[
                      { value: 'grid', label: 'Grid' },
                      { value: 'list', label: 'List' },
                      { value: 'timeline', label: 'Timeline' },
                    ]}
                  />
                </Row>
              </div>
            </Card>

            {/* AI */}
            <Card id="ai" title="AI assistant" description="Claude reads every new memory and helps you find it later">
              <div>
                {(
                  [
                    ['summary', 'Short summary', 'A couple of sentences about what it is'],
                    ['tags', 'Auto-tags', 'AI suggests tags — you decide which to keep'],
                    ['category', 'Category', 'Sort memories into categories automatically'],
                    ['ocr', 'Text in photos', 'Recognize text in screenshots and documents'],
                    ['web', 'Web search in chat', 'Search the web when your memories have no answer'],
                  ] as const
                ).map(([k, t, d]) => (
                  <Row key={k} title={t} description={d}>
                    <Switch checked={ai[k]} onChange={(v) => toggle(k, v)} label={t} />
                  </Row>
                ))}
              </div>

              <div className="mt-6">
                <div className="mb-2 text-sm font-semibold text-ink">Your instructions for AI</div>
                <p className="mb-3 text-[13px] text-ink-3">Tell the AI how to process memories — for example, which language to use for tags.</p>
                <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
                  {instructions.map((i) => (
                    <InstructionRow
                      key={i.key}
                      item={i}
                      saved={saved[i.key] ?? ''}
                      open={openInstr === i.key}
                      onToggle={() => setOpenInstr(openInstr === i.key ? null : i.key)}
                      onSave={(text) => saveInstruction(i.key, text)}
                    />
                  ))}
                </div>
              </div>
            </Card>

            {/* Integrations */}
            <Card id="integrations" title="Integrations" description="Save from wherever you are">
              <div className="space-y-3">
                <TelegramCard initial={telegram} initialCode={telegramCode} />
                <ExtensionAndTokens initial={tokens} />
              </div>
            </Card>

            {/* Data */}
            <Card id="data" title="Your data" description="Everything you save belongs to you">
              <ReindexRow initial={aiStatus} />
            </Card>

            {/* Account */}
            <Card id="account" title="Account">
              <Row title="Sign out" description="On this device">
                <Button size="sm" variant="outline" icon={<LogOut className="size-4" />} onClick={signOut}>
                  Sign out
                </Button>
              </Row>
              <div className="mt-4 rounded-2xl border border-danger/30 bg-danger-soft/40 p-4">
                <div className="text-sm font-semibold text-danger">Delete account</div>
                <p className="mt-1 text-[13px] text-ink-2">All memories, files and collections will be permanently deleted.</p>
                <Button size="sm" variant="danger" className="mt-3" onClick={() => setConfirmDelete(true)}>
                  Delete account
                </Button>
              </div>
            </Card>
          </div>
        </div>

        <DeleteAccountDialog open={confirmDelete} hasPassword={me.hasPassword} onClose={() => setConfirmDelete(false)} />
      </Page>
    </AppFrame>
  );
}
