# Total Recall Clipper (Chrome extension)

Saves what you're looking at to Total Recall:

- **the toolbar button** — the open page, with an optional note;
- **the context menu** — the page, a link, the selected text (as a quote), an image, or an article: pick
  the part of the page to keep and its text is saved with the link;
- **X / Twitter threads** — read from the open page (the server can't download X) and saved with their
  text and pictures.

A toast on the page and a notification say whether it worked.

## Setup

```bash
cd chrome-extension
npm install
npm run build
```

Then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick
`chrome-extension/dist`.

To connect it, open Total Recall → **Settings → Integrations → Browser extension → Connect**: it creates a
personal API token. Paste the server address and the token into the extension's options page and press
**Check connection**. Revoke the token in the same place to disconnect.

## Development

```bash
npm run dev       # Vite with hot reload (load chrome-extension/dist unpacked)
npm run lint      # type check
```

The manifest is `src/manifest.ts` (Manifest V3, built with `@crxjs/vite-plugin`). The extension talks to
the app's `/api/v1/memories` with `Authorization: Bearer tr_…`; `e2e/extension.spec.ts` sends what it sends (a page, a link, a quote, an
article, a thread, a picture) and checks the memories that come out.
