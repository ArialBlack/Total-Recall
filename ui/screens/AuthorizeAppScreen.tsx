'use client';

import { Sparkles } from 'lucide-react';
import { Button } from '../primitives/Button';
import { cn } from '../lib/cn';
import { AuthLayout, AuthNotice } from './LoginScreen';

/** A link that looks like a large Button (it leads back to the app) */
const linkButton = 'inline-flex h-12 items-center justify-center rounded-xl px-5 text-[15px] font-medium transition-all duration-150 active:scale-[0.98]';

export interface AuthorizeAppScreenProps {
  /** As the app registered itself: "Claude" */
  appName: string;
  /** Where the browser goes back to: "claude.ai" — the real address, whatever the name says */
  returnHost: string;
  /** Who is signed in here */
  account: string;
  /** "Allow": a form with the request in hidden fields */
  action?: (formData: FormData) => void;
  fields?: Record<string, string>;
  /** "Deny": back to the app with access_denied */
  denyHref?: string;
  loading?: boolean;
  error?: string;
  /** Allowed: the browser is on its way back; the link if it didn't go */
  doneHref?: string;
  /** The request can't be handled (unknown app, unregistered address): why */
  invalid?: string;
}

/** /oauth/authorize: an MCP app (claude.ai…) asks for access to the memories; the person decides */
export function AuthorizeAppScreen({ appName, returnHost, account, action, fields = {}, denyHref, loading, error, doneHref, invalid }: AuthorizeAppScreenProps) {
  if (invalid) {
    return <AuthLayout title="This link doesn’t work" subtitle={invalid}>{null}</AuthLayout>;
  }
  if (doneHref) {
    return (
      <AuthLayout title="Access allowed" subtitle={`${appName} can now use your memories.`}>
        <AuthNotice>Going back to {returnHost}… If nothing happens, press the button.</AuthNotice>
        <a href={doneHref} className={cn(linkButton, 'mt-6 w-full bg-accent text-accent-ink shadow-card hover:bg-accent-strong')}>
          Back to {returnHost}
        </a>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title={`Allow ${appName}?`} subtitle={`${appName} wants to use your memories in its chats.`}>
      <div role="group" aria-label="App" className="mt-8 flex items-center gap-3.5 rounded-2xl border border-line p-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <Sparkles className="size-5" />
        </span>
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-ink">{appName}</div>
          <div className="truncate text-[13px] text-ink-3">
            from <span className="font-medium text-ink-2">{returnHost}</span> · as {account}
          </div>
        </div>
      </div>
      <p className="mt-4 text-[13px] leading-5 text-ink-3">
        It will search and read your memories, and edit, organize and delete them when you ask it to. You can disconnect it any time in
        Settings → Integrations.
      </p>
      <form className="mt-6 flex gap-3" action={action} onSubmit={action ? undefined : (e) => e.preventDefault()}>
        {Object.entries(fields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <a href={denyHref ?? '#'} className={cn(linkButton, 'flex-1 border border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2')}>
          Deny
        </a>
        <Button type="submit" size="lg" className="flex-1" loading={loading}>
          Allow
        </Button>
      </form>
      {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
    </AuthLayout>
  );
}
