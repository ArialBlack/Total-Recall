import 'server-only';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { PassThrough, type Readable } from 'node:stream';
import zlib from 'node:zlib';

/**
 * Fetching user-supplied URLs (pages, og:images) without SSRF:
 * - only http(s), standard redirects followed by hand (max 5), each hop checked again;
 * - the address is checked at connect time (custom DNS lookup), so DNS rebinding
 *   and names pointing to 127.0.0.1 / 10.x / 169.254.169.254 are refused;
 * - size and time limits; gzip / deflate / br.
 * FETCH_ALLOW_PRIVATE="host:port,…" lets tests reach a local fixture server.
 */

export class FetchError extends Error {
  constructor(
    message: string,
    /** true — retrying won't help (blocked address, 404, too large) */
    public readonly permanent: boolean,
  ) {
    super(message);
  }
}

export interface Fetched {
  /** Final URL after redirects */
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

const MAX_REDIRECTS = 5;
const USER_AGENT = 'Mozilla/5.0 (compatible; TotalRecallBot/1.0)';

const blocked = new net.BlockList();
for (const [a, p] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32]] as const)
  blocked.addSubnet(a, p, 'ipv6');

/** Loopback, private, link-local, CGNAT, multicast, reserved, documentation ranges */
export function isBlockedAddress(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return isBlockedAddress(mapped[1]);
    return blocked.check(ip, 'ipv6');
  }
  return net.isIPv4(ip) ? blocked.check(ip, 'ipv4') : true;
}

function allowList() {
  return (process.env.FETCH_ALLOW_PRIVATE ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

const blockedError = (host: string) => new FetchError(`Blocked address: ${host} is in a private network`, true);

/** http(s) URL or a FetchError */
export function parseHttpUrl(input: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    throw new FetchError('Not a valid URL', true);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchError('Only http and https links can be saved', true);
  if (url.username || url.password) throw new FetchError('Links with a login in them can’t be saved', true);
  return url;
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

function guardedLookup(allowed: boolean) {
  return (hostname: string, options: dns.LookupOptions, callback: LookupCb) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, '');
      const list = addresses as dns.LookupAddress[];
      if (!list.length) return callback(Object.assign(new Error(`Can’t resolve ${hostname}`), { code: 'ENOTFOUND' }), '');
      if (!allowed && list.some((a) => isBlockedAddress(a.address))) return callback(blockedError(hostname) as NodeJS.ErrnoException, '');
      if (options.all) callback(null, list);
      else callback(null, list[0].address, list[0].family);
    });
  };
}

function decompress(res: http.IncomingMessage): Readable {
  switch ((res.headers['content-encoding'] ?? '').toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return res.pipe(zlib.createGunzip());
    case 'deflate':
      return res.pipe(zlib.createInflate());
    case 'br':
      return res.pipe(zlib.createBrotliDecompress());
    default:
      return res.pipe(new PassThrough());
  }
}

type Hop = { redirect: string } | Fetched;

function requestOnce(url: URL, { maxBytes, accept, timeoutMs }: Required<FetchOptions>): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const port = url.port || (url.protocol === 'https:' ? '443' : '80');
    const allowed = allowList().includes(`${host}:${port}`);
    // IP literals skip DNS lookup: check them here
    if (net.isIP(host) && !allowed && isBlockedAddress(host)) return reject(blockedError(host));

    const fail = (e: unknown) => {
      clearTimeout(deadline);
      req.destroy();
      if (e instanceof FetchError) return reject(e);
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.startsWith('Blocked address')) return reject(new FetchError(msg, true));
      const code = (e as NodeJS.ErrnoException)?.code;
      reject(new FetchError(code === 'ENOTFOUND' ? `Can’t find ${host}` : `Couldn’t load the page: ${msg}`, code === 'ENOTFOUND'));
    };
    const deadline = setTimeout(() => fail(new FetchError('The site took too long to answer', false)), timeoutMs);

    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      {
        method: 'GET',
        lookup: guardedLookup(allowed) as unknown as typeof dns.lookup,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: accept,
          'Accept-Language': 'en,ru;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          clearTimeout(deadline);
          return resolve({ redirect: res.headers.location });
        }
        const declared = Number(res.headers['content-length'] ?? 0);
        if (declared > maxBytes) return fail(new FetchError('The file is too large', true));
        const chunks: Buffer[] = [];
        let size = 0;
        const body = decompress(res);
        body.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) return fail(new FetchError('The file is too large', true));
          chunks.push(c);
        });
        body.on('error', fail);
        body.on('end', () => {
          clearTimeout(deadline);
          resolve({ url: url.toString(), status, contentType: String(res.headers['content-type'] ?? ''), body: Buffer.concat(chunks) });
        });
      },
    );
    req.on('error', fail);
    req.end();
  });
}

export interface FetchOptions {
  maxBytes?: number;
  accept?: string;
  timeoutMs?: number;
}

export async function safeFetch(input: string, options: FetchOptions = {}): Promise<Fetched> {
  const opts: Required<FetchOptions> = {
    maxBytes: options.maxBytes ?? 5 * 1024 * 1024,
    accept: options.accept ?? 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    timeoutMs: options.timeoutMs ?? 15_000,
  };
  let url = parseHttpUrl(input);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await requestOnce(url, opts);
    if ('redirect' in res) {
      url = parseHttpUrl(res.redirect, url);
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new FetchError('The page doesn’t exist (404)', true);
    if (res.status === 401 || res.status === 403) throw new FetchError(`The site doesn’t let us read the page (${res.status})`, true);
    if (res.status >= 400) throw new FetchError(`The site answered with an error (${res.status})`, res.status < 500 && res.status !== 429);
    return res;
  }
  throw new FetchError('Too many redirects', true);
}
