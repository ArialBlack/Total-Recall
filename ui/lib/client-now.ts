import { useSyncExternalStore } from 'react';

const noSubscribe = () => () => {};
const serverNow = () => null;
// The snapshot has to be stable between renders: a new value at most once a minute
let cached: Date | null = null;
const browserNow = () => {
  if (!cached || Date.now() - cached.getTime() > 60_000) cached = new Date();
  return cached;
};

/**
 * The time in the browser's own zone, or null on the server and while hydrating. Text that depends
 * on the zone ("Good morning", today's date) would not match the server's (often UTC) render, and a
 * mismatch makes React re-render the whole document — dropping the theme class on <html>.
 */
export function useClientNow(): Date | null {
  return useSyncExternalStore(noSubscribe, browserNow, serverNow);
}
