import type { Metadata } from 'next';
import { resetTokenValid } from '@/server/services/password-reset';
import { ResetForm } from './ResetForm';

// The token is in the address: pictures on the page must not get it in Referer
export const metadata: Metadata = { title: 'New password · Total Recall', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/** The link from the "Forgot password" letter: /reset-password?token=… */
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = '' } = await searchParams;
  return <ResetForm token={token} invalid={!(await resetTokenValid(token))} />;
}
