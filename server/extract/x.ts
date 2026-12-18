import 'server-only';
import { FetchError, safeFetch } from '../fetch';
import { decodeHtml, parsePage, type ParsedPage } from './page';

/**
 * Posts on X (Twitter). The page of a post is a script shell: X puts the post into its meta tags
 * only now and then, and from a data-center address under a burst of shares it often sends a page
 * titled "X" with nothing else. So a post is read from X's embed data (what embedded tweets on
 * other sites use: cdn.syndication.twimg.com, no key); the page is the fallback, and a page with
 * nothing in it is a temporary failure, tried again later.
 * X_SYNDICATION_URL and X_PAGE_ORIGIN point tests at the fixture site.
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

/**
 * The post from the embed data, as a page would give it; undefined when there is none
 * (deleted, private, the endpoint down): the caller reads the page instead.
 */
export async function fetchTweet(id: string): Promise<(ParsedPage & { truncated: boolean }) | undefined> {
  const base = process.env.X_SYNDICATION_URL || 'https://cdn.syndication.twimg.com';
  let t: Tweet;
  try {
    const res = await safeFetch(`${base}/tweet-result?id=${id}&lang=en&token=${token(id)}`, { accept: 'application/json', timeoutMs: 10_000 });
    t = JSON.parse(res.body.toString('utf8')) as Tweet;
  } catch (e) {
    console.warn('[x] embed data', id, e instanceof Error ? e.message : e);
    return undefined;
  }
  if (t.__typename && t.__typename !== 'Tweet') {
    console.warn('[x] embed data', id, t.__typename);
    return undefined;
  }
  const text = plainText(t);
  const who = author(t);
  if (!text && !who) return undefined;

  const quoted = t.quoted_tweet ? plainText(t.quoted_tweet) : '';
  const image =
    t.mediaDetails?.find((m) => m.media_url_https)?.media_url_https ?? t.photos?.find((p) => p.url)?.url ?? t.video?.poster;
  return {
    url: `https://x.com/${t.user?.screen_name ?? 'i'}/status/${id}`,
    title: who ? `${who} on X` : undefined,
    description: text || undefined,
    siteName: 'x.com',
    image,
    text: [text, quoted && `Quoting ${t.quoted_tweet && author(t.quoted_tweet) ? `${author(t.quoted_tweet)}: ` : ''}${quoted}`]
      .filter(Boolean)
      .join('\n\n'),
    truncated: !!t.note_tweet,
  };
}

/**
 * The post for a link to it: the embed data, and for a long post (cut short there) the text of
 * its page when the page has more of it. Undefined without embed data: the caller reads the page.
 */
export async function readXPost(id: string, url: string, timeoutMs = 15_000): Promise<ParsedPage | undefined> {
  const tweet = await fetchTweet(id);
  if (!tweet?.truncated) return tweet;
  try {
    const res = await safeFetch(xPageUrl(url), { timeoutMs });
    const page = parsePage(decodeHtml(res.body, res.contentType), res.url);
    const full = page.description;
    if (!isEmptyXPage(page) && full && full.length > (tweet.description?.length ?? 0)) {
      return { ...tweet, description: full, text: tweet.text?.replace(tweet.description ?? '', full) || full };
    }
  } catch (e) {
    console.warn('[x] long post page', id, e instanceof Error ? e.message : e);
  }
  return tweet;
}

/** The post's page without tracking (?s=09, ?t=…), at X_PAGE_ORIGIN in tests */
export function xPageUrl(url: string): string {
  const u = new URL(url);
  const origin = process.env.X_PAGE_ORIGIN;
  return origin ? `${origin}${u.pathname}` : `https://x.com${u.pathname}`;
}

/** Temporary: tried again by the queue; the message stays if every try got the empty page */
export const emptyXPageError = () => new FetchError('X didn’t show the post — try again in a few minutes', false);
