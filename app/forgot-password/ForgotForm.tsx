'use client';

import { useActionState } from 'react';
import { ForgotPasswordScreen } from '@/ui/screens/PasswordScreens';
import { sendResetLink, type ForgotState } from './actions';

export function ForgotForm() {
  const [state, action, pending] = useActionState<ForgotState, FormData>(sendResetLink, {});
  return <ForgotPasswordScreen action={action} loading={pending} error={state.error} sentTo={state.sentTo} defaultEmail={state.email} />;
}
