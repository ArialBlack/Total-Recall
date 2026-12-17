'use client';

import { useActionState } from 'react';
import { RegisterScreen } from '@/ui/screens/RegisterScreen';
import { signInWithGoogle } from '../login/actions';
import { register, type RegisterState } from './actions';

export function RegisterForm({ callbackUrl, googleEnabled }: { callbackUrl?: string; googleEnabled: boolean }) {
  const [state, action, pending] = useActionState<RegisterState, FormData>(register.bind(null, callbackUrl), {});
  const signInHref = callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : '/login';
  return (
    <RegisterScreen
      // React resets the form after the action; name and email come back as defaults
      action={action}
      loading={pending}
      error={state.error}
      defaultName={state.name}
      defaultEmail={state.email}
      googleEnabled={googleEnabled}
      googleAction={() => signInWithGoogle(callbackUrl)}
      signInHref={signInHref}
    />
  );
}
