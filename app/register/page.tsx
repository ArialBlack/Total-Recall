import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { googleEnabled } from '@/lib/auth';
import { registrationEnabled } from '@/lib/constants/auth';
import { RegisterForm } from './RegisterForm';

export const metadata: Metadata = { title: 'Create an account · Total Recall' };
export const dynamic = 'force-dynamic';

/** Sign-up: only while REGISTRATION_ENABLED=true, otherwise there is no such page */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  if (!registrationEnabled()) notFound();
  const { callbackUrl } = await searchParams;
  return <RegisterForm callbackUrl={callbackUrl} googleEnabled={googleEnabled} />;
}
