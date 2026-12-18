'use client';

import { useActionState, useEffect } from 'react';
import { AuthorizeAppScreen } from '@/ui/screens/AuthorizeAppScreen';
import { allowAccess, type AuthorizeState } from './actions';

interface Props {
  appName: string;
  returnHost: string;
  account: string;
  fields: Record<string, string>;
  denyHref: string;
}

export function AuthorizeForm(props: Props) {
  const [state, action, pending] = useActionState<AuthorizeState, FormData>(allowAccess, {});
  // Allowed: the browser goes back to the app with the code
  useEffect(() => {
    if (state.redirectTo) window.location.href = state.redirectTo;
  }, [state.redirectTo]);
  return <AuthorizeAppScreen {...props} action={action} loading={pending} error={state.error} doneHref={state.redirectTo} />;
}
