'use server';

import { ZodError } from 'zod';
import { requestPasswordReset } from '@/server/services/password-reset';

export interface ForgotState {
  error?: string;
  email?: string;
  sentTo?: string;
}

export async function sendResetLink(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = String(formData.get('email') ?? '').trim();
  try {
    await requestPasswordReset({ email });
  } catch (e) {
    if (e instanceof ZodError) return { error: 'Enter your email', email };
    console.error('[forgot-password]', e);
    return { error: 'Couldn’t send the letter — try again in a few minutes', email };
  }
  return { sentTo: email };
}
