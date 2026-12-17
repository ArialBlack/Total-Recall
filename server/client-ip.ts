/**
 * The client's address for rate limits. Behind the reverse proxy (Traefik) the first X-Forwarded-For
 * entry is the client: the proxy drops forwarded headers it didn't get from a trusted source.
 */
export function clientIp(headers: Headers) {
  return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown';
}
