import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { deniedRedirect, parseAuthorize, publicOrigin } from '@/server/services/oauth';
import { AuthorizeAppScreen } from '@/ui/screens/AuthorizeAppScreen';
import { AuthorizeForm } from './AuthorizeForm';
import { AUTHORIZE_FIELDS, returnHost } from './shared';

// The app's request is in the address: pictures on the page must not get it in Referer
export const metadata: Metadata = { title: 'Allow access · Total Recall', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/**
 * /oauth/authorize?response_type=code&client_id&redirect_uri&code_challenge&code_challenge_method=S256&state&resource
 * — an MCP client (claude.ai…) asks for access. proxy.ts sends a signed-out visitor to /login first and back here.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const origin = publicOrigin();
  const parsed = await parseAuthorize(query, origin);
  if (parsed.kind === 'invalid') return <AuthorizeAppScreen appName="" returnHost="" account="" invalid={parsed.message} />;
  // A wrong request from a known app: it hears about it at its own address
  if (parsed.kind === 'redirect') redirect(parsed.to);
  const user = (await auth())?.user;
  const fields = Object.fromEntries(
    AUTHORIZE_FIELDS.flatMap((k) => {
      const v = query[k];
      const s = Array.isArray(v) ? v[0] : v;
      return s ? [[k, s]] : [];
    }),
  );
  const r = parsed.request;
  return (
    <AuthorizeForm
      appName={r.client.name}
      returnHost={returnHost(r.redirectUri)}
      account={user?.email ?? user?.name ?? 'you'}
      fields={fields}
      denyHref={deniedRedirect(r, origin)}
    />
  );
}
