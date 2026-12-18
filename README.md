<h1 align="center">Total Recall</h1>

<p align="center">
  <b>A personal memory for everything you want to keep.</b><br>
  Save links, notes, photos, files and products in a second — from the web, your browser, your phone or Telegram —<br>
  and find them later by their words or by what they mean. Ask questions and get answers from your own memories.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-7c5cff"></a>
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-Docker-2496ed">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-black">
  <img alt="PostgreSQL + pgvector" src="https://img.shields.io/badge/PostgreSQL-pgvector-336791">
</p>

![The feed](docs/screenshots/feed.png)

> **This is Total Recall 2** — a large refactoring of the first version. The backend is rewritten around a
> REST API and a job queue, vectors moved from Qdrant into PostgreSQL (pgvector), the interface is redesigned,
> and there is a new Android app.

## Why Total Recall

Bookmarks get lost, screenshots pile up in the camera roll, notes end up in five different apps. Total
Recall is one calm place for all of it. You drop something in, and it reads the page, describes the photo,
pulls the text out of the PDF, suggests tags and a collection — so that months later a vague question like
*"that ramen place in Osaka"* or *"what did I want to buy for Dad?"* still finds it.

It is self-hosted and yours: one Docker image and PostgreSQL. AI is optional — without any keys it is a
fast, private archive with full-text search.

## Features

### Capture anything

- **Links** — the page is read for you: title, text, cover image, site name and, for shops, the price.
- **Notes** — rich text with headings, lists, links and quotes.
- **Photos and albums** — previews, the date the photo was taken (EXIF), HEIC support.
- **Files** — PDF, Word and text documents; their text becomes searchable.
- **Products** — price, currency, store and who it's for; a photo of a price tag is enough.
- **Quick capture** right in the feed: paste a link, type a thought or drop a file. Add a note on *why* it
  matters — it helps both you and the AI find it later.

<p align="center">
  <img src="docs/screenshots/capture.png" width="49%" alt="New memory dialog">
  <img src="docs/screenshots/memory-product.png" width="49%" alt="A product memory">
</p>

### Find it again

- **Search by meaning and by words at once.** Vector search (Voyage AI embeddings in pgvector) and
  PostgreSQL full-text search run together and are merged into one ranking. "car" finds a note about an
  automobile; "running" finds "run". Russian and English word forms are understood. Results show the
  matching passage and a match score.
- **Answer from your memory.** When your search reads like a question, an answer appears above the results,
  with numbered links to the memories it came from — and a separate *Beyond your memory* part from general
  knowledge and the web, clearly kept apart.
- **Filters** by type, collection and period; `#tag` searches; recent searches.
- **⌘K command palette** for instant search and navigation from anywhere.
- **Related memories** on every memory page.

![Search with an answer from your memory](docs/screenshots/search-answer.png)

### Ask your memory

Chat with **one memory**, **a collection** or **everything you've saved**. Answers cite their sources, can
search the web when your memories don't have the answer, and can be **saved as a memory** of their own —
and later asked again with fresh data.

<p align="center">
  <img src="docs/screenshots/memory-chat.png" width="49%" alt="Chat about a memory">
  <img src="docs/screenshots/ai-answer.png" width="49%" alt="A saved AI answer">
</p>

### Organize without effort

- **AI enrichment** — a short summary, suggested tags and a category for every memory, descriptions of
  photos and the text on them. Suggestions wait for your approval; nothing you typed is overwritten.
- **Collections** with emoji and descriptions, plus **smart collections**: Unsorted, Unread links and more.
- **Tags** as a cloud or a list — rename, merge and delete them in one place.
- **Favorites**, bulk selection, and four feed layouts: grid, list, timeline and photos by month.
- **Your own AI instructions** — tell it how to tag, categorize, describe photos and summarize pages.

<p align="center">
  <img src="docs/screenshots/collections.png" width="49%" alt="Collections">
  <img src="docs/screenshots/tags.png" width="49%" alt="Tags">
</p>

### To-do, watchlist and shopping

Any memory can become a to-do with a verb — **watch, read, play, listen, buy, visit, cook** — a due date and
a person it's for. See them as a list grouped by Overdue, Today and Later, or on a calendar. Products form a
**shopping list** with what's *left to spend*, filtered by who the gifts are for.

<p align="center">
  <img src="docs/screenshots/todo.png" width="49%" alt="To-do list">
  <img src="docs/screenshots/shopping.png" width="49%" alt="Shopping list">
</p>

### Photos

A gallery of everything you've snapped or saved, by date, with AI descriptions that make photos findable by
what's in them.

![Photos](docs/screenshots/photos.png)

### Works everywhere, day and night

A responsive interface for desktop and phone, with light, dark and system themes.

<p align="center">
  <img src="docs/screenshots/mobile-feed.png" width="24%" alt="Feed on a phone">
  <img src="docs/screenshots/mobile-memory.png" width="24%" alt="A memory on a phone">
  <img src="docs/screenshots/mobile-search.png" width="24%" alt="Search on a phone">
</p>

![Dark theme](docs/screenshots/feed-dark.png)

## Integrations

| | |
|---|---|
| **Telegram bot** | Send the bot a link, a note, a photo, an album or a file — it becomes a memory and the bot replies with a link to it. Connect your chat with a one-time code from Settings. [Learn more](telegram-bot/README.md) |
| **Chrome extension** | Save the open page with a note, or right-click to save a link, a selected quote, an image, a chosen part of an article, or a whole X / Twitter thread. [Learn more](chrome-extension/README.md) |
| **Android app** | Share anything from any app — a link, text, photos, a file — and it's saved in the background, offline too. Browse the feed, collections and search, edit notes. Sign in through your browser. [Learn more](docs/android.md) — and see [the note below](#a-note-on-the-android-app). |
| **Claude (MCP)** | Your memories as an MCP server: ask Claude to find things, tidy up tags, sort the unsorted into collections or edit a note — in Claude Code, claude.ai or Claude Desktop. Connect with a button and a click on "Allow". [How](#ask-claude-about-your-memories-mcp) |
| **Personal API tokens** | Connect your own scripts and tools; each token acts as you and can be revoked any time. See the [architecture notes](docs/architecture.md). |
| **AI providers** | Claude (Anthropic) for enrichment, photo descriptions and chat; Voyage AI for search by meaning; Tavily for web search; an optional on-premise vision service ([vision-cpu](vision-cpu/README.md): Florence-2 for descriptions and NudeNet for nudity detection, on the CPU) for photos the main model declines. Every part is optional. |
| **Google sign-in and email** | Sign in with Google or a password; "Forgot password" letters over any SMTP server. Private by default: sign-up for anyone is one setting away ([how](docs/self-hosting.md#sign-up)). |

![Integrations in Settings](docs/screenshots/settings-integrations.png)

### Ask Claude about your memories (MCP)

Total Recall is an [MCP](https://modelcontextprotocol.io) server at `https://<your-server>/api/mcp`. Connect it to
Claude and talk to your archive in any chat: *"what did I save about home servers?"*, *"sort the unsorted
links into collections"*, *"merge the tags `ai` and `ии`"*, *"add a note to the Lisbon trip"*.

**Tools:** search (by words and by meaning), browse with filters (collection, tag, kind, unsorted, unread,
to-do), read a memory in full; edit a memory (title, note, text, category, tags, collections, favorite,
to-do); add many memories to collections or tag them at once; create, rename and delete collections; rename,
merge and delete tags; save a new note or link; delete memories (the assistant is told to ask you first).
Read-only and destructive tools are marked as such, so the client can ask before each change.

**Connect:**

- **Claude Code** — one command, then sign in through the browser:
  ```bash
  claude mcp add --transport http --scope user total-recall https://<your-server>/api/mcp
  ```
  In a new session run `/mcp` → `total-recall` → **Authenticate**: the browser opens Total Recall, you sign
  in and press **Allow**. Without a browser at hand, Settings → Integrations → Claude → **Connect** gives the
  same command with a personal token instead.
- **claude.ai and Claude Desktop** — Settings → Connectors → **Add custom connector** with the URL above
  (Settings → Integrations → Claude shows it with a copy button), then **Allow**. claude.ai connects from
  Anthropic's cloud, so the server must be reachable from the internet over HTTPS — a `localhost` install
  works with Claude Code only.
- **Any other MCP client** — Streamable HTTP; OAuth 2.1 or `Authorization: Bearer tr_…` with a personal token.

**Access:** every connection is listed in Settings → Integrations and stops working the moment you revoke
it. Under the hood it's OAuth 2.1 as the MCP spec wants it: discovery from the 401
(`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), clients registered on
the fly (RFC 7591) or known by a metadata document (CIMD), PKCE S256, access tokens for an hour and refresh
tokens that rotate on every use. These tokens work on `/api/mcp` only, not on the REST API.

### A note on the Android app

To be upfront: the author is a full-stack web developer, not a Kotlin developer. The Android app was
**vibe-coded** — written with an AI assistant. It has instrumented tests that run on a real phone, and it
works, but its code hasn't been reviewed by an experienced Android developer. Issues and pull requests are
very welcome.

## Quality

- **Playwright end-to-end tests** — about 160 tests that drive the real app in a browser, each with its own
  user, also run against the production Docker image. Every feature comes with its tests.
- **Storybook** — every screen and component in light and dark, on desktop and phone, and in three visual
  styles (Modern, Gradient and Glass Air — the app uses Glass Air).
- **Android instrumented tests** on a connected phone, against a local server.

## Your data

- **Self-hosted** — runs on your server with Docker; your files stay on your disk.
- **Private by default** — every account sees only its own memories; files are served only to their owner.
- **Account controls** — profile and avatar, password change and reset (other sessions end at once), and
  deleting the account together with all its data and files.
- **Export** any collection to Markdown.

## Get started

- [Self-hosting](docs/self-hosting.md) — run it with Docker Compose and configure the optional parts.
- [Development](docs/development.md) — local setup, Storybook, tests and project layout.
- [Architecture](docs/architecture.md) — how it works inside, and the REST API.
- [Telegram bot](telegram-bot/README.md) · [Chrome extension](chrome-extension/README.md) ·
  [Android app](docs/android.md) · [vision-cpu](vision-cpu/README.md)

## Built with

Next.js 16 and React 19 · PostgreSQL with pgvector and full-text search · Prisma · pg-boss · Auth.js ·
Tailwind CSS · Storybook · Playwright · Claude, Voyage AI and Tavily · grammY · Florence-2 and NudeNet ·
Kotlin and Jetpack Compose

## License

[MIT](LICENSE) — free to use, modify and share.
