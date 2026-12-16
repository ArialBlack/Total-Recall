import type { ReactNode } from 'react';
import { requireUserId } from '@/lib/session';
import { AppProviders } from './AppProviders';

/** Everything behind sign-in. proxy.ts redirects too; this is the server-side guarantee. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireUserId();
  return <AppProviders>{children}</AppProviders>;
}
