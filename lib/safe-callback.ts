/** Where to go after signing in: only same-site paths, never another origin */
export function safeCallbackUrl(url: string | undefined | null): string {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return '/';
  if (url.startsWith('/login')) return '/';
  return url;
}
