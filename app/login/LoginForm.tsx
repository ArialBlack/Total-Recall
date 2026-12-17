'use client';

import { useActionState } from 'react';
import { LoginScreen } from '@/ui/screens/LoginScreen';
import { signInWithGoogle, signInWithPassword, type LoginState } from './actions';

export function LoginForm({
  callbackUrl,
  googleEnabled,
  registerHref,
  forgotPasswordHref,
  notice,
  initialError,
}: {
  callbackUrl?: string;
  googleEnabled: boolean;
  registerHref?: string;
  forgotPasswordHref?: string;
  notice?: string;
  initialError?: string;
}) {
  const [state, action, pending] = useActionState<LoginState, FormData>(
    signInWithPassword.bind(null, callbackUrl),
    { error: initialError }
  );

  return (
    <LoginScreen
      // React resets the form after the action; the email comes back via defaultEmail
      action={action}
      loading={pending}
      error={state.error}
      defaultEmail={state.email}
      googleEnabled={googleEnabled}
      googleAction={() => signInWithGoogle(callbackUrl)}
      registerHref={registerHref}
      forgotPasswordHref={forgotPasswordHref}
      // Gone after a failed attempt: the error says what matters then
      notice={state.error ? undefined : notice}
    />
  );
}
