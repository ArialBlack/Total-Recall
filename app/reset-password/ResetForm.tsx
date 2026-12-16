'use client';

import { useActionState } from 'react';
import { ResetPasswordScreen } from '@/ui/screens/PasswordScreens';
import { saveNewPassword, type ResetState } from './actions';

export function ResetForm({ token, invalid }: { token: string; invalid: boolean }) {
  const [state, action, pending] = useActionState<ResetState, FormData>(saveNewPassword, { invalid });
  return <ResetPasswordScreen action={action} token={token} loading={pending} error={state.error} invalid={state.invalid} />;
}
