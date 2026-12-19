import 'server-only';
import { FetchError, safeFetch } from '../fetch';
import { decodeHtml, parsePage, type ParsedPage } from './page';

/**
 * Posts on X (Twitter). The page of a post is a script shell: X puts the post into its meta tags
 * only now and then, and from a data-center address under a burst of shares it often sends a page
 * titled "X" with nothing else. So a post is read from X's embed data (what embedded tweets on
 * other sites use: cdn.syndication.twimg.com, no key), then from FxTwitter (X answers 403 to a
 * data-center server there); the page is the last resort, and a page with nothing in it is a
 * temporary failure, tried again later.
 * X_SYNDICATION_URL, X_FX_URL and X_PAGE_ORIGIN point tests at the fixture site.
 */

const X_HOSTS = new Set(['x.com', 'twitter.com', 'mobile.twitter.com', 'mobile.x.com']);

export function isXUrl(url: string): boolean {
  try {
    return X_HOSTS.has(new URL(url).hostname.replace(/^www\./, '').toLowerCase());
  } catch {
    return false;
  }
}

/** The post's id: x.com/<user>/status/<id>, x.com/i/web/status/<id> */
export function xStatusId(url: string): string | undefined {
  if (!isXUrl(url)) return undefined;
  return new URL(url).pathname.match(/\/status(?:es)?\/(\d{1,25})(?:\/|$)/)?.[1];
}

/** "@user on X" from the link itself: a title for a post saved as a bare "X" */
export function xTitleFromUrl(url: string): string | undefined {
  if (!xStatusId(url)) return undefined;
  const user = new URL(url).pathname.split('/')[1];
  return user && user !== 'i' ? `@${user} on X` : undefined;
}

/** X's own titles when it shows nothing: the page is empty, not the post */
export const isXPlaceholderTitle = (title?: string | null) => !title || /^\s*(x|twitter)\s*$/i.test(title);

/** The page has nothing of the post: no description, a bare "X" for a title */
export const isEmptyXPage = (page: ParsedPage) => !page.description && isXPlaceholderTitle(page.title);

/** The token the embed endpoint asks for: derived from the id (as react-tweet does) */
function token(id: string) {
  return ((Number(id) / 1e15) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, '');
}

interface Entities {
  urls?: { url: string; expanded_url?: string; display_url?: string }[];
  media?: { url: string }[];
}
interface Tweet {
  __typename?: string;
  text?: string;
  entities?: Entities;
  user?: { name?: string; screen_name?: string };
  mediaDetails?: { type?: string; media_url_https?: string }[];
  photos?: { url?: string }[];
  video?: { poster?: string };
  quoted_tweet?: Tweet;
  /** A long post: `text` is only its beginning */
  note_tweet?: unknown;
}

/** t.co links → the real ones; the link to the post's own photo goes (the photo is the cover) */
function plainText(t: Tweet): string {
  let text = t.text ?? '';
  for (const u of t.entities?.urls ?? []) text = text.split(u.url).join(u.expanded_url ?? u.display_url ?? u.url);
  for (const m of t.entities?.media ?? []) text = text.split(m.url).join('');
  return text.replace(/[ \t]+\n/g, '\n').trim();
}

const author = (t: Tweet) => {
  const name = t.user?.name?.trim();
  const handle = t.user?.screen_name ? `@${t.user.screen_name}` : undefined;
  return name && handle ? `${name} (${handle})` : (name ?? handle);
};

/** A log line about a post: `[x] <memory id or "preview"> <post id> …` */
export const xLog = (who: string, id: string, what: string) => console.log(`[x] ${who} post ${id} ${what}`);

/** Why there was no post: for the log and for the error the user sees */
export type XResult = { post: ParsedPage & { truncated: boolean }; reason?: undefined } | { post?: undefined; reason: string };

const kb = (n: number) => `${Math.round(n / 1024)} KB`;

/**
 * The post from the embed data, as a page would give it; a reason when there is none (deleted,
 * private, the endpoint refused): the caller reads the page instead.
 */
export async function fetchTweet(id: string, who = '-'): Promise<XResult> {
  const base = process.env.X_SYNDICATION_URL || 'https://cdn.syndication.twimg.com';
  const started = Date.now();
  let t: Tweet;
  let body = '';
  try {
    const res = await safeFetch(`${base}/tweet-result?id=${id}&lang=en&token=${token(id)}`, { accept: 'application/json', timeoutMs: 10_000 });
    body = res.body.toString('utf8');
    t = JSON.parse(body) as Tweet;
  } catch (e) {
    const reason = e instanceof SyntaxError ? `not JSON: ${body.slice(0, 120).replace(/\s+/g, ' ')}` : e instanceof Error ? e.message : String(e);
    xLog(who, id, `embed data: ${reason} (${Date.now() - started} ms)`);
    return { reason: `embed data: ${reason}` };
  }
  if (t.__typename && t.__typename !== 'Tweet') {
    // TweetTombstone: deleted, or from a protected account
    xLog(who, id, `embed data: ${t.__typename}`);
    return { reason: `embed data: ${t.__typename}` };
  }
  const text = plainText(t);
  const author_ = author(t); // not `who`: that is the log's label
  if (!text && !author_) {
    xLog(who, id, `embed data: no post in the answer: ${body.slice(0, 160).replace(/\s+/g, ' ') || '(empty)'}`);
    return { reason: 'embed data: no post in the answer' };
  }

  const quoted = t.quoted_tweet ? plainText(t.quoted_tweet) : '';
  const image =
    t.mediaDetails?.find((m) => m.media_url_https)?.media_url_https ?? t.photos?.find((p) => p.url)?.url ?? t.video?.poster;
  xLog(
    who,
    id,
    `embed data: ok, ${text.length} chars${image ? ', picture' : ''}${quoted ? ', quote' : ''}${t.note_tweet ? ', long post' : ''} (${Date.now() - started} ms)`,
  );
  return { post: {
    url: `https://x.com/${t.user?.screen_name ?? 'i'}/status/${id}`,
    title: author_ ? `${author_} on X` : undefined,
    description: text || undefined,
    siteName: 'x.com',
    image,
    text: [text, quoted && `Quoting ${t.quoted_tweet && author(t.quoted_tweet) ? `${author(t.quoted_tweet)}: ` : ''}${quoted}`]
      .filter(Boolean)
      .join('\n\n'),
    truncated: !!t.note_tweet,
  } };
}

/** What X's page of a post was, for the log: "HTTP 200, 245 KB, title "X", no description" */
export function describeXPage(res: { status: number; body: Buffer }, page: ParsedPage) {
  const title = page.title ? `title "${page.title.slice(0, 60)}"` : 'no title';
  return `HTTP ${res.status}, ${kb(res.body.length)}, ${title}, ${page.description ? `description ${page.description.length} chars` : 'no description'}`;
}

interface FxTweet {
  text?: string;
  author?: { name?: string; screen_name?: string };
  media?: { all?: { type?: string; url?: string; thumbnail_url?: string }[] };
  quote?: FxTweet;
}

const fxAuthor = (t: FxTweet) => author({ user: t.author });

/**
 * The post from FxTwitter (api.fxtwitter.com, the open service behind fxtwitter.com previews):
 * X refuses its embed data to data-center addresses (403) and shows them an empty page, while
 * FxTwitter answers servers. Its text is whole (long posts too), with t.co links already real.
 */
export async function fetchFxTwitter(id: string, url: string, who = '-'): Promise<XResult> {
  const base = process.env.X_FX_URL || 'https://api.fxtwitter.com';
  const user = new URL(url).pathname.split('/')[1] || 'i';
  const started = Date.now();
  let j: { code?: number; message?: string; tweet?: FxTweet };
  let body = '';
  try {
    const res = await safeFetch(`${base}/${encodeURIComponent(user)}/status/${id}`, { accept: 'application/json', timeoutMs: 10_000 });
    body = res.body.toString('utf8');
    j = JSON.parse(body);
  } catch (e) {
    const reason = e instanceof SyntaxError ? `not JSON: ${body.slice(0, 120).replace(/\s+/g, ' ')}` : e instanceof Error ? e.message : String(e);
    xLog(who, id, `fxtwitter: ${reason} (${Date.now() - started} ms)`);
    return { reason: `fxtwitter: ${reason}` };
  }
  const t = j.tweet;
  const text = t?.text?.trim() ?? '';
  const author_ = t ? fxAuthor(t) : undefined;
  if (j.code !== 200 || !t || (!text && !author_)) {
    const reason = `${j.code ?? 'no code'} ${j.message ?? 'no post in the answer'}`;
    xLog(who, id, `fxtwitter: ${reason}`);
    return { reason: `fxtwitter: ${reason}` };
  }
  const media = t.media?.all ?? [];
  const image = media.find((m) => m.type === 'photo' && m.url)?.url ?? media.find((m) => m.thumbnail_url)?.thumbnail_url;
  const quoted = t.quote?.text?.trim() ?? '';
  xLog(who, id, `fxtwitter: ok, ${text.length} chars${image ? ', picture' : ''}${quoted ? ', quote' : ''} (${Date.now() - started} ms)`);
  return {
    post: {
      url: `https://x.com/${t.author?.screen_name ?? 'i'}/status/${id}`,
      title: author_ ? `${author_} on X` : undefined,
      description: text || undefined,
      siteName: 'x.com',
      image,
      text: [text, quoted && `Quoting ${t.quote && fxAuthor(t.quote) ? `${fxAuthor(t.quote)}: ` : ''}${quoted}`].filter(Boolean).join('\n\n'),
      truncated: false,
    },
  };
}

/**
 * The post for a link to it: X's embed data; FxTwitter when X refuses it (or cut a long post
 * short); the page for the rest of a long post. Without a post, the reasons: the caller reads the page.
 */
export async function readXPost(id: string, url: string, who = '-', timeoutMs = 15_000): Promise<XResult> {
  const result = await fetchTweet(id, who);
  const tweet = result.post;
  if (tweet && !tweet.truncated) return result;
  const fx = await fetchFxTwitter(id, url, who);
  if (fx.post) return fx;
  if (!tweet) return { reason: [result.reason, fx.reason].filter(Boolean).join('; ') };
  try {
    const res = await safeFetch(xPageUrl(url), { timeoutMs });
    const page = parsePage(decodeHtml(res.body, res.contentType), res.url);
    xLog(who, id, `page of the long post: ${describeXPage(res, page)}`);
    const full = page.description;
    if (!isEmptyXPage(page) && full && full.length > (tweet.description?.length ?? 0)) {
      return { post: { ...tweet, description: full, text: tweet.text?.replace(tweet.description ?? '', full) || full } };
    }
  } catch (e) {
    xLog(who, id, `page of the long post: ${e instanceof Error ? e.message : e}`);
  }
  return result;
}

/** The post's page without tracking (?s=09, ?t=…), at X_PAGE_ORIGIN in tests */
export function xPageUrl(url: string): string {
  const u = new URL(url);
  const origin = process.env.X_PAGE_ORIGIN;
  return origin ? `${origin}${u.pathname}` : `https://x.com${u.pathname}`;
}

/**
 * Temporary: tried again by the queue; the message stays if every try got nothing. It says what
 * X answered: "X didn’t show the post (embed data: …; page: empty) — try again in a few minutes"
 */
export const emptyXPageError = (embed?: string, page = 'empty') =>
  new FetchError(`X didn’t show the post (${[embed, `page: ${page}`].filter(Boolean).join('; ')}) — try again in a few minutes`, false);
