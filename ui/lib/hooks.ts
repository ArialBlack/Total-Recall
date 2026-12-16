import { useState, useSyncExternalStore } from 'react';

const noSubscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

/** False on the server and while hydrating, true afterwards (portals, browser-only values) */
export function useHydrated(): boolean {
  return useSyncExternalStore(noSubscribe, onClient, onServer);
}

const UNSET = Symbol('unset');

/**
 * Runs `reset` during render whenever `key` changes, including the first render — React's
 * "adjust state when a prop changes" pattern, without the extra pass a setState in an effect costs.
 * `reset` may only set this component's own state.
 */
export function useResetOn(key: unknown, reset: () => void) {
  const [seen, setSeen] = useState<unknown>(UNSET);
  if (!Object.is(seen, key)) {
    setSeen(key);
    reset();
  }
}
