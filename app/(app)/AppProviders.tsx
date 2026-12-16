'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { AppActionsProvider, hrefFor, type AppActions } from '@/ui/layout/AppActions';
import { Toast } from '@/ui/primitives/Overlay';
import { signOutAction } from './actions';
import { accountApi, chatApi, collectionApi, contactApi, memoryApi, searchApi, settingsApi, tagApi, telegramApi, todoApi } from './api-client';

/** Connects the screens to the Next.js router and to /api/v1 */
export function AppProviders({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  const actions = useMemo<AppActions>(
    () => ({
      navigate: (key, id) => router.push(hrefFor(key, id)),
      openMemory: (id) => router.push(hrefFor('memory', id)),
      signOut: () => void signOutAction(),
      refresh: () => router.refresh(),
      // After changes the frame (sidebar counters) re-renders on the server
      memories: memoryApi(() => router.refresh()),
      collections: collectionApi(() => router.refresh()),
      tags: tagApi(() => router.refresh()),
      todos: todoApi(),
      contacts: contactApi(() => router.refresh()),
      settings: settingsApi(() => router.refresh()),
      account: accountApi(() => router.refresh()),
      telegram: telegramApi(),
      search: searchApi(),
      chat: chatApi(),
      reportError: (message) => setError(message),
    }),
    [router]
  );

  return (
    <AppActionsProvider value={actions}>
      {children}
      {error && (
        <div role="alert" className="fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 lg:bottom-6">
          <Toast icon={<AlertTriangle />}>Couldn’t save: {error}</Toast>
        </div>
      )}
    </AppActionsProvider>
  );
}
