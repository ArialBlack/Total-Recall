'use server';

import { redirect } from 'next/navigation';
import { ZodError } from 'zod';
import { HttpError } from '@/server/errors';
import { resetPassword } from '@/server/services/password-reset';

export interface ResetState {
  error?: string;
  invalid?: boolean;
}

export async function saveNewPassword(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const token = String(formData.get('token') ?? '');
  const password = String(formData.get('password') ?? '');
  if (password !== String(formData.get('confirm') ?? '')) return { error: 'The two passwords differ' };
  try {
    await resetPassword({ token, password });
  } catch (e) {
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? 'Choose another password' };
    if (e instanceof HttpError && e.status === 400) return { invalid: true };
    throw e;
  }
  redirect('/login?notice=password-reset');
}
