'use client';

import { useActionState, useEffect } from 'react';
import { ConnectDeviceScreen } from '@/ui/screens/ConnectDeviceScreen';
import { connectDevice, type ConnectState } from './actions';

interface Props {
  appName: string;
  device: string;
  account: string;
  fields: Record<string, string>;
  cancelHref: string;
}

export function ConnectForm(props: Props) {
  const [state, action, pending] = useActionState<ConnectState, FormData>(connectDevice, {});
  // Connected: the browser goes to the app's address (the app opens and takes the code)
  useEffect(() => {
    if (state.redirectTo) window.location.href = state.redirectTo;
  }, [state.redirectTo]);
  return <ConnectDeviceScreen {...props} action={action} loading={pending} error={state.error} doneHref={state.redirectTo} />;
}
