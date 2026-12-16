'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import type { ChatMessage, Collection, Contact, Memory, MemoryKind, User } from '../types';
import { AppShell, type AppShellProps, type NavKey } from './AppShell';
import { useAppActions } from './AppActions';
import { CommandPalette } from '../features/CommandPalette';
import { CaptureDialog } from '../features/CaptureDialog';
import { ChatPanel } from '../features/ChatPanel';
import { CollectionDialog } from '../features/CollectionCard';
import { Drawer } from '../primitives/Overlay';

export interface AppData {
  user: User;
  collections: Collection[];
  recent: Memory[];
  /** Address book (in the mobile app — synced from the phone) */
  contacts?: Contact[];
  /** Open to-dos — the counter in the navigation */
  openTodos?: number;
  /** Open to-dos past their day — the counter turns red */
  overdueTodos?: number;
  /** The zone saved for the user ("Today" on the server); the app keeps it in step with the browser */
  timezone?: string;
  /** "Ask your memory" drawer: the current conversation */
  ask?: { messages: ChatMessage[]; suggestions?: string[]; savedAnswerId?: string };
}

interface FrameApi {
  data: AppData;
  /** The new-memory dialog; dropped files come along */
  openCapture: (kind?: MemoryKind, files?: File[]) => void;
  /** The new-collection dialog; the created collection opens */
  openNewCollection: () => void;
  openPalette: () => void;
  /** Ask your memory: the latest conversation, or this one (Continue in chat from search) */
  openAsk: (conversationId?: string) => void;
  navigate: (key: NavKey, id?: string) => void;
  openMemory: (id: string) => void;
}

const FrameContext = createContext<FrameApi | null>(null);

export function useFrame() {
  const ctx = useContext(FrameContext);
  if (!ctx) throw new Error('useFrame must be used inside <AppFrame>');
  return ctx;
}

/** App data if rendered inside <AppFrame> (components also live in standalone stories) */
export function useAppData(): AppData | null {
  return useContext(FrameContext)?.data ?? null;
}

/** Once per page load at most: a failed save isn't retried on every screen */
let timezoneSent = false;

/**
 * "Today" on the server (overdue counters) follows the user's zone: the browser's one is saved
 * when it differs from the stored one — first visit, or a trip.
 */
function useSyncedTimezone(saved: string | undefined) {
  const { settings } = useAppActions();
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!settings || !tz || tz === saved || timezoneSent) return;
    timezoneSent = true;
    settings.update({ timezone: tz }).catch(() => undefined);
  }, [settings, saved]);
}

/**
 * Screen frame: navigation + global overlays (⌘K, new memory, "Ask your memory").
 * In the app, onNavigate/onOpenMemory become router.push calls.
 */
export function AppFrame({
  data,
  children,
  onNavigate: onNavigateProp,
  onOpenMemory: onOpenMemoryProp,
  ...shell
}: Omit<AppShellProps, 'user' | 'collections' | 'onNew' | 'onOpenPalette' | 'onAsk' | 'onNavigate' | 'todoCount' | 'todoOverdue'> & {
  data: AppData;
  children: ReactNode;
  onNavigate?: (key: NavKey, id?: string) => void;
  onOpenMemory?: (id: string) => void;
}) {
  const actions = useAppActions();
  const onNavigate = onNavigateProp ?? actions.navigate;
  const onOpenMemory = onOpenMemoryProp ?? actions.openMemory;
  const [palette, setPalette] = useState(false);
  const [capture, setCapture] = useState<{ kind: MemoryKind; files?: File[] } | null>(null);
  /** The chat drawer: closed, or open (on a given conversation) */
  const [ask, setAsk] = useState<false | { conversationId?: string }>(false);
  const [newCollection, setNewCollection] = useState(false);

  useSyncedTimezone(data.timezone);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const api: FrameApi = {
    data,
    openCapture: (kind = 'note', files) => setCapture({ kind, files }),
    openNewCollection: () => setNewCollection(true),
    openPalette: () => setPalette(true),
    openAsk: (conversationId) => setAsk({ conversationId }),
    navigate: (key, id) => onNavigate?.(key, id),
    openMemory: (id) => onOpenMemory?.(id),
  };

  return (
    <FrameContext.Provider value={api}>
      <AppShell
        {...shell}
        user={data.user}
        collections={data.collections}
        todoCount={data.openTodos}
        todoOverdue={data.overdueTodos}
        onNavigate={onNavigate}
        onNew={() => setCapture({ kind: 'note' })}
        onNewCollection={() => setNewCollection(true)}
        onOpenPalette={() => setPalette(true)}
        onAsk={() => setAsk({})}
        onSignOut={actions.signOut}
      >
        {children}
      </AppShell>

      <CommandPalette
        open={palette}
        onClose={() => setPalette(false)}
        recent={data.recent}
        collections={data.collections}
        onSelect={(id, query) => {
          setPalette(false);
          // The search screen keeps it among the recent searches
          if (id === 'search') return onNavigate?.('search', query);
          if (id === 'ask') setAsk({});
          else if (id === 'new-note') setCapture({ kind: 'note' });
          else if (id === 'new-link') setCapture({ kind: 'link' });
          else if (id === 'new-photo') setCapture({ kind: 'image' });
          else if (id === 'new-product') setCapture({ kind: 'product' });
          else if (['favorites', 'collections', 'settings', 'todo'].includes(id)) onNavigate?.(id as NavKey);
          else if (data.collections.some((c) => c.id === id)) onNavigate?.('collection', id);
          else onOpenMemory?.(id);
        }}
      />

      {capture && (
        <CaptureDialog
          open
          onClose={() => setCapture(null)}
          collections={data.collections}
          contacts={data.contacts}
          initialKind={capture.kind}
          initialFiles={capture.files}
          onOpenMemory={(id) => {
            setCapture(null);
            onOpenMemory?.(id);
          }}
        />
      )}

      <CollectionDialog
        open={newCollection}
        onClose={() => setNewCollection(false)}
        onSaved={(c) => actions.collections && onNavigate?.('collection', c.id)}
      />

      <Drawer open={!!ask} onClose={() => setAsk(false)} width={460}>
        <ChatPanel
          title="Ask your memory"
          context="Answers from all your memories"
          messages={data.ask?.messages ?? []}
          scope={{ scope: 'global' }}
          conversationId={ask ? ask.conversationId : undefined}
          suggestions={data.ask?.suggestions}
          onClose={() => setAsk(false)}
          onOpenMemory={(id) => {
            setAsk(false);
            onOpenMemory?.(id);
          }}
          canSave
          savedAnswerId={data.ask?.savedAnswerId}
          emptyIcon={<Sparkles className="size-5" />}
        />
      </Drawer>
    </FrameContext.Provider>
  );
}
