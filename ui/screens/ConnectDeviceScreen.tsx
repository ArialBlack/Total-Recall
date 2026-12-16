'use client';

import { Smartphone } from 'lucide-react';
import { Button } from '../primitives/Button';
import { cn } from '../lib/cn';
import { AuthLayout, AuthNotice } from './LoginScreen';

/** A link that looks like a large Button (it leads to the app's own address) */
const linkButton = 'inline-flex h-12 items-center justify-center rounded-xl px-5 text-[15px] font-medium transition-all duration-150 active:scale-[0.98]';

export interface ConnectDeviceScreenProps {
  /** "Total Recall for Android" */
  appName: string;
  /** "Pixel 8" */
  device: string;
  /** Who is signed in here */
  account: string;
  /** "Connect": a form with the request in hidden fields */
  action?: (formData: FormData) => void;
  /** The request's fields, sent back with the form */
  fields?: Record<string, string>;
  /** "Cancel": back to the app without connecting */
  cancelHref?: string;
  loading?: boolean;
  error?: string;
  /** Connected: the browser is on its way back to the app; the link if it didn't go */
  doneHref?: string;
  /** The page was opened without a valid request from the app */
  invalid?: boolean;
}

/** /connect: an app asks to sign in to this account; the person confirms */
export function ConnectDeviceScreen({ appName, device, account, action, fields = {}, cancelHref, loading, error, doneHref, invalid }: ConnectDeviceScreenProps) {
  if (invalid) {
    return <AuthLayout title="This link doesn’t work" subtitle="Open the app and press “Sign in” again.">{null}</AuthLayout>;
  }
  if (doneHref) {
    return (
      <AuthLayout title="Connected" subtitle={`${appName} on ${device} is signed in as ${account}.`}>
        <AuthNotice>Going back to the app… If nothing happens, press the button.</AuthNotice>
        <a href={doneHref} className={cn(linkButton, 'mt-6 w-full bg-accent text-accent-ink shadow-card hover:bg-accent-strong')}>
          Open the app
        </a>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Connect this device?" subtitle={`${appName} wants to sign in to your account.`}>
      <div role="group" aria-label="Device" className="mt-8 flex items-center gap-3.5 rounded-2xl border border-line p-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <Smartphone className="size-5" />
        </span>
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-ink">{device}</div>
          <div className="truncate text-[13px] text-ink-3">as {account}</div>
        </div>
      </div>
      <p className="mt-4 text-[13px] leading-5 text-ink-3">
        The app will see, add and change your memories. You can disconnect it any time in Settings → Integrations.
      </p>
      <form className="mt-6 flex gap-3" action={action} onSubmit={action ? undefined : (e) => e.preventDefault()}>
        {Object.entries(fields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <a href={cancelHref ?? '#'} className={cn(linkButton, 'flex-1 border border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2')}>
          Cancel
        </a>
        <Button type="submit" size="lg" className="flex-1" loading={loading}>
          Connect
        </Button>
      </form>
      {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
    </AuthLayout>
  );
}
