import type { Metadata } from 'next';
import { auth } from '@/lib/auth';
import { CLIENT_NAMES, deniedRedirect, parseConnect } from '@/server/services/device-auth';
import { ConnectDeviceScreen } from '@/ui/screens/ConnectDeviceScreen';
import { ConnectForm } from './ConnectForm';

// The app's request is in the address: pictures on the page must not get it in Referer
export const metadata: Metadata = { title: 'Connect a device · Total Recall', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/**
 * /connect?client=android&device=…&state=…&challenge=… — an app signs in through the browser.
 * proxy.ts sends a signed-out visitor to /login first and back here after.
 */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const request = parseConnect(await searchParams);
  const user = (await auth())?.user;
  const account = user?.email ?? user?.name ?? 'you';
  if (!request) return <ConnectDeviceScreen appName="" device="" account={account} invalid />;
  return (
    <ConnectForm
      appName={CLIENT_NAMES[request.client]}
      device={request.device}
      account={account}
      fields={{ client: request.client, device: request.device, state: request.state, challenge: request.challenge }}
      cancelHref={deniedRedirect(request)}
    />
  );
}
