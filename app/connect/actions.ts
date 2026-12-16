'use server';

import { auth } from '@/lib/auth';
import { createDeviceCode, parseConnect } from '@/server/services/device-auth';

export interface ConnectState {
  /** Connected: where to send the browser (the app's address with the code) */
  redirectTo?: string;
  error?: string;
}

/** "Connect" on /connect: a one-time code for the signed-in user, handed to the app */
export async function connectDevice(_prev: ConnectState, form: FormData): Promise<ConnectState> {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: 'You were signed out — reload the page and sign in again' };
  const request = parseConnect(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])));
  if (!request) return { error: 'This link doesn’t work — press “Sign in” in the app again' };
  try {
    return { redirectTo: await createDeviceCode(userId, request) };
  } catch (e) {
    console.error('[connect]', e);
    return { error: 'Couldn’t connect — try again' };
  }
}
