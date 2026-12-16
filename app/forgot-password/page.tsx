import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { mailEnabled } from '@/server/mail';
import { ForgotForm } from './ForgotForm';

export const metadata: Metadata = { title: 'Forgot password · Total Recall' };
export const dynamic = 'force-dynamic';

/** Without SMTP there is no letter to send: no page either */
export default function ForgotPasswordPage() {
  if (!mailEnabled()) notFound();
  return <ForgotForm />;
}
