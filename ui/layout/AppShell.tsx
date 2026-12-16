'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import {
  Home,
  Search,
  Star,
  FolderHeart,
  Settings,
  Plus,
  Moon,
  Sun,
  LogOut,
  Sparkles,
  Hash,
  ChevronLeft,
  ListTodo,
} from 'lucide-react';
import type { Collection, User } from '../types';
import { cn } from '../lib/cn';
import { Avatar, Kbd } from '../primitives/Display';
import { IconButton } from '../primitives/Button';
import { Menu, MenuItem, MenuSeparator } from '../primitives/Overlay';

export type NavKey =
  | 'home'
  | 'search'
  | 'todo'
  | 'favorites'
  | 'collections'
  | 'tags'
  | 'settings'
  | 'memory'
  | 'collection'
  /** A smart collection (Unsorted, Unread links…): id is its SmartCollectionId */
  | 'smart';

const nav: { key: NavKey; label: string; icon: typeof Home; href: string }[] = [
  { key: 'home', label: 'Feed', icon: Home, href: '/' },
  { key: 'search', label: 'Search', icon: Search, href: '/search' },
  { key: 'todo', label: 'To-do', icon: ListTodo, href: '/todo' },
  { key: 'favorites', label: 'Favorites', icon: Star, href: '/favorites' },
  { key: 'collections', label: 'Collections', icon: FolderHeart, href: '/collections' },
  { key: 'tags', label: 'Tags', icon: Hash, href: '/tags' },
];

function watchHtmlClass(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => obs.disconnect();
}
const isDark = () => document.documentElement.classList.contains('dark');
const notDark = () => false;

/** Light/dark theme toggle via a class on <html> */
export function useTheme() {
  const dark = useSyncExternalStore(watchHtmlClass, isDark, notDark);
  return {
    dark,
    toggle: () => saveTheme(document.documentElement.classList.toggle('dark') ? 'dark' : 'light'),
  };
}

export type ThemeChoice = 'light' | 'dark' | 'system';
/** localStorage key; app/layout.tsx applies it before the first paint */
export const THEME_KEY = 'tr-theme';

const THEME_EVENT = 'tr:theme';
// Private mode: the choice lives only in this tab
let unsavedTheme: ThemeChoice | null = null;

export function saveTheme(t: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    unsavedTheme = t;
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

function readThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    /* private mode */
  }
  return unsavedTheme ?? 'system';
}
function watchThemeChoice(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
const defaultThemeChoice = (): ThemeChoice => 'system';

/** The theme picked in Settings (kept in the browser, applied before the first paint) */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(watchThemeChoice, readThemeChoice, defaultThemeChoice);
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="relative flex size-8 items-center justify-center rounded-[10px] bg-ink text-canvas">
        <span className="font-display text-[17px] font-bold leading-none">R</span>
        <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-canvas bg-accent" />
      </span>
      {!compact && <span className="font-display text-[19px] font-semibold tracking-tight text-ink">Total Recall</span>}
    </div>
  );
}

function SidebarLink({
  active,
  icon,
  children,
  count,
  countAlert,
  onClick,
}: {
  active?: boolean;
  icon: ReactNode;
  children: ReactNode;
  count?: number;
  /** The counter in red, with this explanation (e.g. "2 overdue") */
  countAlert?: string;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-9 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors [&_svg]:size-[18px]',
        active ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
      )}
    >
      <span className={cn(active ? 'text-accent' : 'text-ink-3')}>{icon}</span>
      <span className="flex-1 truncate text-left">{children}</span>
      {count !== undefined && (
        <span title={countAlert} className={cn('text-xs tabular-nums', countAlert ? 'font-semibold text-danger' : 'text-ink-3')}>
          {count}
          {countAlert && <span className="sr-only">, {countAlert}</span>}
        </span>
      )}
    </button>
  );
}

export interface AppShellProps {
  active: NavKey;
  children: ReactNode;
  user: User;
  collections: Collection[];
  activeCollectionId?: string;
  /** Title in the mobile header */
  mobileTitle?: string;
  /** "Back" button instead of the logo in the mobile header */
  onBack?: () => void;
  /** Actions on the right of the mobile header */
  mobileActions?: ReactNode;
  /** Hide the bottom navigation (e.g. on the memory screen) */
  hideBottomNav?: boolean;
  onNavigate?: (key: NavKey, id?: string) => void;
  onNew?: () => void;
  /** "+" next to Collections in the sidebar; without it — go to the Collections screen */
  onNewCollection?: () => void;
  onOpenPalette?: () => void;
  onAsk?: () => void;
  /** Open to-dos: a counter next to "To-do" */
  todoCount?: number;
  /** Overdue among them: the counter turns red */
  todoOverdue?: number;
  onSignOut?: () => void;
}

export function AppShell({
  active,
  children,
  user,
  collections,
  activeCollectionId,
  mobileTitle,
  onBack,
  mobileActions,
  hideBottomNav,
  onNavigate,
  onNew,
  onNewCollection,
  onOpenPalette,
  onAsk,
  todoCount,
  todoOverdue,
  onSignOut,
}: AppShellProps) {
  const theme = useTheme();

  return (
    <div className="min-h-screen bg-canvas">
      {/* ===== Desktop: sidebar ===== */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col border-r border-line bg-canvas px-3 pb-3 pt-4 lg:flex">
        <div className="flex items-center justify-between px-2">
          <Logo />
          <IconButton label={theme.dark ? 'Light theme' : 'Dark theme'} size="sm" onClick={theme.toggle}>
            {theme.dark ? <Sun /> : <Moon />}
          </IconButton>
        </div>

        <button
          onClick={onOpenPalette}
          className="mt-5 flex h-10 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 text-sm text-ink-3 shadow-card transition-colors hover:border-line-strong"
        >
          <Search className="size-4" />
          <span className="min-w-0 flex-1 truncate text-left">Search your memory…</span>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </button>

        <button
          onClick={onNew}
          className="mt-2 flex h-10 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-accent-ink shadow-card transition-all hover:bg-accent-strong active:scale-[0.98]"
        >
          <Plus className="size-[18px]" strokeWidth={2.5} />
          New memory
        </button>

        <nav className="mt-5 space-y-0.5">
          {nav.map((n) => (
            <SidebarLink
              key={n.key}
              active={active === n.key}
              icon={<n.icon />}
              count={n.key === 'todo' && todoCount ? todoCount : undefined}
              countAlert={n.key === 'todo' && todoOverdue ? `${todoOverdue} overdue` : undefined}
              onClick={() => onNavigate?.(n.key)}
            >
              {n.label}
            </SidebarLink>
          ))}
          <SidebarLink icon={<Sparkles />} onClick={onAsk}>
            Ask your memory
          </SidebarLink>
        </nav>

        <div className="mt-6 flex items-center justify-between px-3">
          <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">Collections</span>
          <IconButton
            label="New collection"
            size="sm"
            className="-mr-2 size-6"
            onClick={() => (onNewCollection ? onNewCollection() : onNavigate?.('collections'))}
          >
            <Plus />
          </IconButton>
        </div>
        <div className="mt-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {collections.map((c) => (
            <SidebarLink
              key={c.id}
              active={active === 'collection' && activeCollectionId === c.id}
              icon={<span className="text-base leading-none">{c.emoji}</span>}
              count={c.count}
              onClick={() => onNavigate?.('collection', c.id)}
            >
              {c.name}
            </SidebarLink>
          ))}
        </div>

        <Menu
          align="left"
          side="top"
          trigger={({ toggle }) => (
            <button
              onClick={toggle}
              className="mt-2 flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-surface-2"
            >
              <Avatar name={user.name} src={user.avatar} size={32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-ink">{user.name}</div>
                <div className="truncate text-xs text-ink-3">{user.email}</div>
              </div>
            </button>
          )}
        >
          <MenuItem icon={<Settings />} onClick={() => onNavigate?.('settings')}>
            Settings
          </MenuItem>
          <MenuItem icon={theme.dark ? <Sun /> : <Moon />} onClick={theme.toggle}>
            {theme.dark ? 'Light theme' : 'Dark theme'}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<LogOut />} danger onClick={onSignOut}>
            Sign out
          </MenuItem>
        </Menu>
      </aside>

      {/* ===== Mobile: top bar ===== */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line/70 bg-canvas/85 px-3 backdrop-blur-xl lg:hidden">
        {onBack ? (
          <IconButton label="Back" onClick={onBack}>
            <ChevronLeft />
          </IconButton>
        ) : (
          <div className="pl-1">
            <Logo compact />
          </div>
        )}
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold text-ink">{mobileTitle}</h1>
        {mobileActions ?? (
          <>
            <IconButton label="Ask your memory" onClick={onAsk}>
              <Sparkles />
            </IconButton>
            <button onClick={() => onNavigate?.('settings')} aria-label="Profile" className="p-1">
              <Avatar name={user.name} src={user.avatar} size={30} />
            </button>
          </>
        )}
      </header>

      {/* ===== Content ===== */}
      <main className={cn('lg:pl-[264px]', !hideBottomNav && 'pb-24 lg:pb-0')}>{children}</main>

      {/* ===== Mobile: bottom navigation ===== */}
      {!hideBottomNav && (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-canvas/90 pb-safe backdrop-blur-xl lg:hidden">
          <div className="mx-auto flex max-w-md items-end justify-around px-2 pt-1.5">
            {[nav[0], nav[1]].map((n) => (
              <BottomTab key={n.key} active={active === n.key} label={n.label} onClick={() => onNavigate?.(n.key)}>
                <n.icon />
              </BottomTab>
            ))}
            <button
              onClick={onNew}
              aria-label="New memory"
              className="-mt-5 mb-1 flex size-14 items-center justify-center rounded-2xl bg-accent text-accent-ink shadow-lift transition-transform active:scale-95"
            >
              <Plus className="size-6" strokeWidth={2.5} />
            </button>
            <BottomTab active={active === 'todo'} label="To-do" badge={todoCount} badgeAlert={!!todoOverdue} onClick={() => onNavigate?.('todo')}>
              <ListTodo />
            </BottomTab>
            <BottomTab active={active === 'collections' || active === 'collection'} label="Collections" onClick={() => onNavigate?.('collections')}>
              <FolderHeart />
            </BottomTab>
          </div>
        </nav>
      )}
    </div>
  );
}

function BottomTab({
  active,
  label,
  children,
  onClick,
  badge,
  badgeAlert,
}: {
  active?: boolean;
  label: string;
  children: ReactNode;
  onClick?: () => void;
  badge?: number;
  /** Red badge: something is overdue */
  badgeAlert?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-16 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium transition-colors [&_svg]:size-[22px]',
        active ? 'text-accent' : 'text-ink-3'
      )}
    >
      <span className="relative">
        {children}
        {!!badge && (
          <span
            className={cn(
              'absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none ring-2 ring-canvas',
              badgeAlert ? 'bg-danger text-white' : 'bg-accent text-accent-ink'
            )}
          >
            {badge}
          </span>
        )}
      </span>
      {label}
    </button>
  );
}

/** Page header (desktop + mobile) */
export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 text-[13px] font-medium text-ink-3">{eyebrow}</div>}
        <h1 className="font-display text-[28px] font-semibold leading-tight tracking-tight text-ink sm:text-[34px]">
          {title}
        </h1>
        {subtitle && <p className="mt-1.5 text-sm text-ink-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Content width */
export function Page({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div className={cn('mx-auto w-full px-4 py-5 sm:px-6 lg:px-10 lg:py-9', wide ? 'max-w-[1400px]' : 'max-w-6xl', className)}>
      {children}
    </div>
  );
}
