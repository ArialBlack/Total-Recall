import type { Metadata } from 'next';
import { googleEnabled } from '@/lib/auth';
import { registrationEnabled } from '@/lib/constants/auth';
import { mailEnabled } from '@/server/mail';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in · Total Recall' };

/** Errors Auth.js puts into ?error= after an OAuth round-trip */
const oauthErrors: Record<string, string> = {
  AccessDenied: 'This Google account has no access yet',
  Configuration: 'Sign-in is misconfigured on the server',
};

/** ?notice= from where the user came */
const notices: Record<string, string> = {
  'signed-out': 'You were signed out — sign in again.',
  'password-reset': 'Your password is changed. Sign in with the new one.',
  'account-deleted': 'Your account and everything in it are deleted.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; error?: string; notice?: string }>;
}) {
  const { callbackUrl, error, notice } = await searchParams;
  return (
    <LoginForm
      callbackUrl={callbackUrl}
      googleEnabled={googleEnabled}
      registerHref={registrationEnabled() ? `/register${callbackUrl ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : ''}` : undefined}
      forgotPasswordHref={mailEnabled() ? '/forgot-password' : undefined}
      notice={notice ? notices[notice] : undefined}
      initialError={error ? (oauthErrors[error] ?? 'Could not sign in, try again') : undefined}
    />
  );
}
