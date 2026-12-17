'use client';

import { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { Button } from '../primitives/Button';
import { Input, Label } from '../primitives/Field';
import { cn } from '../lib/cn';
import { AuthLayout, AuthNotice } from './LoginScreen';

function BackToSignIn() {
  return (
    <a href="/login" className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-ink">
      <ArrowLeft className="size-3.5" /> Back to sign in
    </a>
  );
}

export interface ForgotPasswordScreenProps {
  /** The form: field `email` */
  action?: (formData: FormData) => void;
  loading?: boolean;
  error?: string;
  /** The letter is on its way (or the email has no account — the page doesn't say) */
  sentTo?: string;
  defaultEmail?: string;
}

/** "Forgot password?": an email → a letter with a one-time link */
export function ForgotPasswordScreen({ action, loading, error, sentTo, defaultEmail }: ForgotPasswordScreenProps) {
  if (sentTo) {
    return (
      <AuthLayout title="Check your inbox">
        <AuthNotice>
          If <strong className="font-semibold text-ink">{sentTo}</strong> has an account, a link to choose a new password is on its way. It
          works for an hour.
        </AuthNotice>
        <p className="mt-4 text-[13px] text-ink-3">No letter? Check spam, or ask again in a few minutes.</p>
        <BackToSignIn />
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Forgot your password?" subtitle="Enter your email — we’ll send you a link to choose a new one.">
      <form className="mt-8 space-y-4" action={action} onSubmit={action ? undefined : (e) => e.preventDefault()}>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            size="lg"
            icon={<Mail />}
            placeholder="you@example.com"
            defaultValue={defaultEmail}
            className={cn(error && 'border-danger/60 focus:border-danger focus:ring-danger/10')}
          />
          {error && <p className="mt-1.5 text-[13px] text-danger">{error}</p>}
        </div>
        <Button type="submit" size="lg" block loading={loading}>
          Send the link
        </Button>
      </form>
      <BackToSignIn />
    </AuthLayout>
  );
}

export interface ResetPasswordScreenProps {
  /** The form: fields `token`, `password`, `confirm` */
  action?: (formData: FormData) => void;
  token: string;
  loading?: boolean;
  error?: string;
  /** The link is used, expired or made up */
  invalid?: boolean;
}

/** The link from the letter: a new password, twice */
export function ResetPasswordScreen({ action, token, loading, error, invalid }: ResetPasswordScreenProps) {
  const [show, setShow] = useState(false);
  if (invalid) {
    return (
      <AuthLayout title="This link doesn’t work" subtitle="It was already used, or more than an hour has passed. Ask for a new one.">
        {/* ui/ has no Next router (it runs in Storybook too) */}
        {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
        <Button size="lg" block className="mt-8" onClick={() => (window.location.href = '/forgot-password')}>
          Get a new link
        </Button>
        <BackToSignIn />
      </AuthLayout>
    );
  }
  const field = (name: string, label: string, autoFocus?: boolean) => (
    <div>
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        type={show ? 'text' : 'password'}
        autoComplete="new-password"
        required
        minLength={8}
        autoFocus={autoFocus}
        size="lg"
        icon={<Lock />}
        className={cn(error && 'border-danger/60 focus:border-danger focus:ring-danger/10')}
        trailing={
          name === 'password' && (
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? 'Hide password' : 'Show password'}
              className="flex size-9 items-center justify-center rounded-lg text-ink-3 hover:text-ink [&_svg]:size-[18px]"
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          )
        }
      />
    </div>
  );
  return (
    <AuthLayout title="Choose a new password" subtitle="At least 8 characters. You’ll be signed out everywhere else.">
      <form className="mt-8 space-y-4" action={action} onSubmit={action ? undefined : (e) => e.preventDefault()}>
        <input type="hidden" name="token" value={token} />
        {field('password', 'New password', true)}
        {field('confirm', 'Repeat it')}
        {error && <p className="text-[13px] text-danger">{error}</p>}
        <Button type="submit" size="lg" block loading={loading}>
          Save the password
        </Button>
      </form>
      <BackToSignIn />
    </AuthLayout>
  );
}
