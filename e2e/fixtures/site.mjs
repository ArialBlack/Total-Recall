/**
 * A tiny website for capture tests (http://localhost:3999): the e2e server is allowed to
 * fetch it (FETCH_ALLOW_PRIVATE), every other private address stays blocked.
 */
import http from 'node:http';
import { createRequire } from 'node:module';

const sharp = createRequire(import.meta.url)('sharp');
const PORT = Number(process.env.FIXTURE_PORT ?? 3999);

const png = (w, h, color) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();
const images = { '/cover.png': await png(1200, 630, '#3366ff'), '/lamp.png': await png(800, 800, '#cc2222') };

const page = (head, body) => `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

const article = page(
  `<title>Fixture article — Fixture Site</title>
   <meta property="og:title" content="Fixture article">
   <meta property="og:description" content="An article made for tests">
   <meta property="og:site_name" content="Fixture Site">
   <meta property="og:image" content="/cover.png">`,
  `<nav>Menu Home About</nav>
   <article><h1>Fixture article</h1>
   <p>The quick brown fox explores pgvector and Postgres full-text search.</p>
   <p>A second paragraph keeps the reader busy.</p></article>
   <footer>© Fixture</footer>`,
);

const product = page(
  `<title>Portable lamp | Lamp Store</title>
   <meta property="og:site_name" content="Lamp Store">
   <meta property="og:image" content="/lamp.png">
   <script type="application/ld+json">${JSON.stringify({
     '@context': 'https://schema.org',
     '@graph': [
       { '@type': 'WebSite', name: 'Lamp Store' },
       { '@type': 'Product', name: 'Portable lamp', image: ['/lamp.png'], offers: { '@type': 'Offer', price: '89.00', priceCurrency: 'usd' } },
     ],
   })}</script>`,
  `<main><h1>Portable lamp</h1><p>Iron red, rechargeable.</p></main>`,
);

// A product with a price in meta tags and no site name: the store comes from the domain
const gadget = page(
  `<title>Pocket gadget</title>
   <meta property="product:price:amount" content="12.50">
   <meta property="product:price:currency" content="EUR">`,
  `<main><h1>Pocket gadget</h1></main>`,
);

// "Привет мир" in windows-1251, declared only in <meta>
const cyrillic = Buffer.concat([
  Buffer.from('<!doctype html><html><head><meta charset="windows-1251"><title>'),
  Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x20, 0xec, 0xe8, 0xf0]),
  Buffer.from('</title></head><body><p>text</p></body></html>'),
]);

// An old-style essay: a layout table in a table, paragraphs split by <br><br>, a <p> in an <li>
const essay = page(
  `<title>Old school essay</title>`,
  `<table><tr><td><img src="/cover.png"></td><td>
     <table><tr><td><font>July 2023<br><br>The first paragraph of the essay.<br><br>The second paragraph, after a break.</font></td></tr></table>
     <ul><li><p>A point in a list.</p></li></ul>
   </td></tr></table>`,
);

/**
 * X (server/extract/x.ts): the embed data at /tweet-result, a post's page at /x/<user>/status/<id>.
 * 1111…: a post with a link, a photo and a quote; 3333…: deleted; 2222…: no embed data, and the
 * page is X's empty "X" the first time it is asked for, the post after that (e2e/x-posts.spec.ts).
 */
const X = { post: '1111111111111111111', flaky: '2222222222222222222', deleted: '3333333333333333333', long: '4444444444444444444' };
// A long post: the embed data has only its beginning, the page all of it
const longTweet = {
  __typename: 'Tweet',
  id_str: X.long,
  text: 'A long thread starts here and',
  note_tweet: { id: 'note' },
  user: { name: 'Long Writer', screen_name: 'long' },
};
const xLong = page(
  `<meta property="og:title" content="Long Writer on X">
   <meta property="og:description" content="A long thread starts here and goes on to the very end.">`,
  '',
);
const tweet = {
  __typename: 'Tweet',
  id_str: X.post,
  text: 'Fixture post about pgvector https://t.co/abc123 https://t.co/pic456',
  entities: {
    urls: [{ url: 'https://t.co/abc123', expanded_url: 'https://example.com/pgvector-guide', display_url: 'example.com/pgvector-guide' }],
    media: [{ url: 'https://t.co/pic456' }],
  },
  user: { name: 'Fixture Person', screen_name: 'fixture' },
  mediaDetails: [{ type: 'photo', media_url_https: `http://localhost:${PORT}/cover.png` }],
  quoted_tweet: { text: 'The quoted words', user: { name: 'Other One', screen_name: 'other' } },
};
const xEmpty = page('<title>X</title>', '<noscript>JavaScript is not available.</noscript>');
const xPost = page(
  `<title>Flaky Person on X: "Second try works" / X</title>
   <meta property="og:title" content="Flaky Person on X">
   <meta property="og:description" content="Second try works">`,
  '',
);
const xAsked = new Map();
// FxTwitter (/fx/<user>/status/<id>): only 6666…, a post X's embed data refuses (as X does to servers)
const FX_POST = '6666666666666666666';
const fxTweet = {
  code: 200,
  message: 'OK',
  tweet: {
    id: FX_POST,
    text: 'Seen through FxTwitter: http://example.com/fx-page',
    author: { name: 'Fx Person', screen_name: 'fxperson' },
    media: { all: [{ type: 'video', url: 'http://localhost/v.mp4', thumbnail_url: `http://localhost:${PORT}/cover.png` }] },
    quote: { text: 'Quoted through Fx', author: { name: 'Quoted One', screen_name: 'quoted' } },
  },
};

const server = http.createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  const query = new URL(req.url ?? '/', 'http://x').searchParams;
  const send = (status, type, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': type, ...headers });
    res.end(body);
  };
  if (path === '/health') return send(200, 'text/plain', 'ok');
  if (path === '/article' || path === '/article-2') return send(200, 'text/html; charset=utf-8', article);
  if (path === '/product') return send(200, 'text/html; charset=utf-8', product);
  if (path === '/gadget') return send(200, 'text/html; charset=utf-8', gadget);
  if (path === '/cp1251') return send(200, 'text/html', cyrillic);
  if (path === '/essay') return send(200, 'text/html; charset=utf-8', essay);
  // An OAuth client known by its metadata document (CIMD): its client_id is this URL
  if (path === '/oauth-client.json') {
    return send(
      200,
      'application/json',
      JSON.stringify({
        client_id: `http://localhost:${PORT}/oauth-client.json`,
        client_name: 'Fixture MCP app',
        redirect_uris: ['https://app.example/callback'],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
      }),
    );
  }
  if (path === '/tweet-result') {
    const id = query.get('id');
    if (!query.get('token')) return send(400, 'application/json', '{}');
    if (id === X.post) return send(200, 'application/json', JSON.stringify(tweet));
    if (id === X.long) return send(200, 'application/json', JSON.stringify(longTweet));
    if (id === X.deleted) return send(200, 'application/json', JSON.stringify({ __typename: 'TweetTombstone', tombstone: {} }));
    // What X answers a data-center server
    if (id === FX_POST) return send(403, 'text/html', 'Forbidden');
    return send(404, 'application/json', '{}');
  }
  const fx = path.match(/^\/fx\/[^/]+\/status\/(\d+)$/);
  if (fx) {
    if (fx[1] === FX_POST) return send(200, 'application/json', JSON.stringify(fxTweet));
    return send(404, 'application/json', JSON.stringify({ code: 404, message: 'NOT_FOUND', tweet: null }));
  }
  const xPage = path.match(/^\/x\/[^/]+\/status\/(\d+)$/);
  if (xPage) {
    const n = (xAsked.get(xPage[1]) ?? 0) + 1;
    xAsked.set(xPage[1], n);
    if (xPage[1] === X.long) return send(200, 'text/html; charset=utf-8', xLong);
    return send(200, 'text/html; charset=utf-8', xPage[1] === X.flaky && n > 1 ? xPost : xEmpty);
  }
  if (path === '/to-private')return send(302, 'text/plain', '', { Location: 'http://127.0.0.1:7432/' });
  if (images[path]) return send(200, 'image/png', images[path]);
  send(404, 'text/plain', 'not found');
});
server.listen(PORT, () => console.log(`fixture site on :${PORT}`));
