import 'server-only';
import { HttpError } from './errors';

/**
 * Sliding-window limits kept in the process (one app process; a restart forgets them).
 * Lives on globalThis: route handlers, server actions and NextAuth are separate bundles.
 */

const g = globalThis as unknown as { __rateHits?: Map<string, number[]> };
const hits = () => (g.__rateHits ??= new Map<string, number[]>());

export interface Limit {
  /** Requests allowed per window */
  max: number;
  windowMs: number;
  /** The 429 message */
  message: string;
}

function recent(key: string, windowMs: number, now: number) {
  const list = (hits().get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length) hits().set(key, list);
  else hits().delete(key);
  return list;
}

/** Seconds until a request under this key is allowed again; 0 — allowed now */
export function retryAfter(key: string, limit: Limit, now = Date.now()) {
  const list = recent(key, limit.windowMs, now);
  if (list.length < limit.max) return 0;
  return Math.max(1, Math.ceil((list[list.length - limit.max] + limit.windowMs - now) / 1000));
}

/** Counts a request under this key */
export function hit(key: string, now = Date.now()) {
  const map = hits();
  // Keys of idle clients go away now and then
  if (map.size > 10_000) for (const [k, list] of map) if (now - list[list.length - 1] > 3_600_000) map.delete(k);
  map.set(key, [...(map.get(key) ?? []), now]);
}

export function reset(key: string) {
  hits().delete(key);
}

/** Counts the request, or throws 429 (with Retry-After) when the key is over its limit */
export function rateLimit(key: string, limit: Limit) {
  const wait = retryAfter(key, limit);
  if (wait) throw new HttpError(429, limit.message, { 'Retry-After': String(wait) });
  hit(key);
}

export const LIMITS = {
  /** Requests with one API token */
  token: { max: 120, windowMs: 60_000, message: 'Too many requests — wait a minute' },
  /** Trading sign-in codes for tokens, from one address (the codes can't be guessed anyway) */
  deviceExchange: { max: 30, windowMs: 60_000, message: 'Too many requests — wait a minute' },
  /** OAuth clients registering themselves (RFC 7591), from one address */
  oauthRegister: { max: 20, windowMs: 60 * 60_000, message: 'Too many registrations — try again in an hour' },
  /** OAuth token requests (codes, refreshes, revocations), from one address */
  oauthToken: { max: 60, windowMs: 60_000, message: 'Too many requests — wait a minute' },
  /** Failed password sign-ins to one email */
  signIn: { max: 10, windowMs: 15 * 60_000, message: 'Too many attempts — try again in 15 minutes' },
  /** New accounts from one address */
  signUp: { max: 10, windowMs: 60 * 60_000, message: 'Too many new accounts from here — try again in an hour' },
  /** New accounts on the whole server: a flood of sign-ups stops here */
  signUpTotal: { max: 50, windowMs: 60 * 60_000, message: 'Registration is busy — try again in an hour' },
} satisfies Record<string, Limit>;
