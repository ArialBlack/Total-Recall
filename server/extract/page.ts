import 'server-only';
import * as cheerio from 'cheerio';

/** What a web page tells about itself */
export interface ParsedPage {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  /** Absolute URL of og:image / twitter:image */
  image?: string;
  /** Readable text of the page (for search) */
  text?: string;
  product?: { price?: number; currency?: string; store?: string; name?: string; image?: string };
}

const MAX_TEXT = 200_000;

/** Bytes → string, charset from the header or <meta charset> (windows-1251 sites exist) */
export function decodeHtml(body: Buffer, contentType: string): string {
  let charset = contentType.match(/charset=["']?([\w-]+)/i)?.[1];
  if (!charset) {
    const head = body.subarray(0, 4096).toString('latin1');
    charset = head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  }
  try {
    return new TextDecoder(charset || 'utf-8').decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

const clean = (s?: string | null) => s?.replace(/\s+/g, ' ').trim() || undefined;

/** Whitespace collapsed inside paragraphs; an empty line (or <br><br>) between them stays */
const paragraphs = (s: string) => s.split(/\n\s*\n/).map(clean).filter(Boolean).join('\n\n');

function absolute(src: string | undefined, base: string) {
  if (!src) return undefined;
  try {
    const u = new URL(src, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.,]/g, '').replace(',', '.')) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

type Json = Record<string, unknown>;

/** Every object in JSON-LD: arrays, @graph, nested values */
function* walk(node: unknown): Generator<Json> {
  if (Array.isArray(node)) for (const n of node) yield* walk(n);
  else if (node && typeof node === 'object') {
    yield node as Json;
    for (const v of Object.values(node)) if (v && typeof v === 'object') yield* walk(v);
  }
}

const isType = (o: Json, t: string) => {
  const type = o['@type'];
  return type === t || (Array.isArray(type) && type.includes(t));
};
const nameOf = (v: unknown) => (typeof v === 'string' ? v : v && typeof v === 'object' ? (v as Json).name : undefined) as string | undefined;
const firstImage = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : Array.isArray(v) ? firstImage(v[0]) : v && typeof v === 'object' ? ((v as Json).url as string) : undefined;

function productFromJsonLd($: cheerio.CheerioAPI, base: string): ParsedPage['product'] {
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    let data: unknown;
    try {
      data = JSON.parse($(el).text());
    } catch {
      continue;
    }
    for (const o of walk(data)) {
      if (!isType(o, 'Product')) continue;
      const offers = [...walk(o.offers)].find((x) => isType(x, 'Offer') || isType(x, 'AggregateOffer')) ?? (o.offers as Json | undefined);
      return {
        name: clean(nameOf(o.name)),
        price: num(offers?.price ?? offers?.lowPrice),
        currency: typeof offers?.priceCurrency === 'string' ? offers.priceCurrency.toUpperCase() : undefined,
        // The seller; without one the store is the site itself (set by the caller)
        store: clean(nameOf(offers?.seller)),
        image: absolute(firstImage(o.image), base),
      };
    }
  }
  return undefined;
}

export function parsePage(html: string, url: string): ParsedPage {
  const $ = cheerio.load(html);
  const meta = (...names: string[]) => {
    for (const n of names) {
      const v = $(`meta[property="${n}"]`).attr('content') ?? $(`meta[name="${n}"]`).attr('content');
      if (clean(v)) return clean(v);
    }
    return undefined;
  };

  const host = new URL(url).hostname.replace(/^www\./, '');
  const title = meta('og:title', 'twitter:title') ?? clean($('title').first().text()) ?? clean($('h1').first().text());
  const description = meta('og:description', 'description', 'twitter:description');
  const image = absolute(meta('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src') ?? $('link[rel="image_src"]').attr('href'), url);

  let product = productFromJsonLd($, url);
  const metaPrice = num(meta('product:price:amount', 'og:price:amount'));
  if (metaPrice !== undefined || product) {
    product = {
      ...product,
      price: product?.price ?? metaPrice,
      currency: product?.currency ?? meta('product:price:currency', 'og:price:currency')?.toUpperCase(),
    };
  }

  // Readable text: paragraphs of the main part of the page
  $('script, style, noscript, template, svg, nav, footer, header, aside, form, iframe').remove();
  // <br><br> separates paragraphs on older sites
  $('br').replaceWith('\n');
  const root = ['article', 'main', '[role="main"]'].map((s) => $(s).first()).find((r) => r.length && clean(r.text())) ?? $('body');
  // Only the outermost blocks: a <p> in an <li>, a <td> in a layout <td> would repeat the text
  const all = root.find('h1, h2, h3, h4, p, li, blockquote, pre, td').toArray();
  const isBlock = new Set<unknown>(all);
  const rootNode = root.get(0);
  const outermost = (el: (typeof all)[number]) => {
    for (let p = el.parent; p && p !== rootNode; p = p.parent) if (isBlock.has(p)) return false;
    return true;
  };
  const blocks = all
    .filter(outermost)
    .map((el) => paragraphs($(el).text()))
    .filter(Boolean);
  let text = blocks.join('\n\n');
  if (text.length < 200) {
    // Little in blocks: text in plain <div>s, say
    const whole = paragraphs(root.text());
    if (whole.length > text.length) text = whole;
  }
  if (!text) text = description ?? '';

  return {
    url,
    title,
    description,
    siteName: meta('og:site_name', 'application-name') ?? host,
    image: image ?? product?.image,
    text: text.slice(0, MAX_TEXT) || undefined,
    product,
  };
}
