# Architecture

One Next.js app serves the pages, the REST API and the background jobs. PostgreSQL is the only store for
data: rows, full-text search, vectors (pgvector) and the job queue (pg-boss). Uploaded files live on disk
under `UPLOAD_DIR`.

```
browser ── pages (app/(app)/*) ──┐
extension ─┐                     ├── server/services ── Prisma ── PostgreSQL + pgvector
android ───┤                     │          │                        │
bot ───────┴── /api/v1 (REST) ───┘          │                        │
                                             └── enqueue ──► pg-boss jobs (same process)
                                                               ├── process-memory: fetch, extract, previews
                                                               └── memory-ai: enrich, chunk, embed
```

## Layers

- **`ui/`** — the UI kit and every screen. Screens take view models (`ui/types.ts`) and call the server
  through `AppActions` (`ui/layout/AppActions.tsx`), so the same components run in Storybook with demo
  data and in the app with the API client (`app/(app)/api-client.ts`).
- **`app/`** — server pages load data through `server/services` and render the screens; `app/api/v1/*`
  are thin route handlers around the same services.
- **`server/services/`** — the data layer: validation (zod), access checks (every query is scoped to the
  user), and the shape the UI expects (`memory-view.ts`).
- **`server/jobs/`** — background work on pg-boss. `instrumentation.ts` starts the workers in the app
  process (`WORKERS=off` turns them off; they never start during `next build`).
- **`server/ai/`** — providers behind small interfaces (`Generator`, `Embedder`, web search, vision
  fallback). `AI_PROVIDER=fake` swaps in a deterministic provider for tests.

## Capture and processing

1. `POST /api/v1/memories` (JSON or multipart) creates the memory with status `processing` and stores its
   files (`server/storage.ts`, one folder per user).
2. The `process-memory` job fills it in: a link's page is fetched through `safeFetch` (SSRF protection,
   size and time limits) and parsed (title, text, cover, site, price); photos get dimensions, the EXIF
   date and previews (sharp); PDF and Word files give their text. The memory becomes `ready`, or `failed`
   with a message the user sees and can retry.
3. The `memory-ai` job enriches and indexes it: photo descriptions and text in photos, a summary,
   suggested tags and a category (only empty fields are filled; tags stay suggestions until accepted), then
   the text is split into chunks and embedded. Input fingerprints (`aiHash`, `indexHash`) skip work when
   nothing changed. An AI failure never fails the memory.

## Search

`server/services/search.ts` runs one SQL query with two halves:

- **words** — full-text search over a generated `tsvector` (title, tags, excerpt, summary, note, text…),
  Russian stemming for Cyrillic and English stemming for Latin words;
- **meaning** — the query's embedding against the memories' chunks (cosine distance, HNSW index), the
  best chunk per memory above a similarity threshold.

The two rankings are merged with reciprocal rank fusion. Without embeddings it is search by words alone,
as the ⌘K palette always is. Related memories use the centroid of a memory's chunks.

## Chat and answers

`POST /api/v1/chat` streams Server-Sent Events (`meta`, `sources`, `delta`, `searching`, `web`, `done`,
`error`). The context depends on the scope: the whole memory (with up to 4 photos), or the best chunks of
a hybrid search within a collection or across everything. The answer cites memories as `[n]`; a "Beyond
your memory" part may add the model's knowledge and web results. Conversations are stored; an answer can be
saved as a memory of kind `answer` and asked again later with fresh data.

## Auth

- Auth.js v5 with JWT sessions: email and password (bcrypt), Google for existing users.
- The JWT carries the user's `sessionVersion`; a password change or reset raises it, which signs out
  every other session. A stale cookie is cleared through `/api/session/end`.
- Personal API tokens (`Authorization: Bearer tr_…`, only a sha256 is stored) let the extension, the bot
  and scripts call `/api/v1`. Some endpoints (tokens, account) accept the browser session only.
- The Android app signs in through the browser, like OAuth with PKCE. It opens
  `/connect?client=android&device=…&state=…&challenge=…`; the person signs in as usual and confirms the
  device. The page then sends the browser to `totalrecall://auth` with a one-time code, valid for 2 minutes;
  only the code's hash is stored. The app trades the code and its verifier for its own API token
  (`POST /auth/device`). It signs out with `DELETE /tokens/current`.
- Sign-up (`/register`) exists only with `REGISTRATION_ENABLED=true` (`lib/constants/auth.ts`, read per
  request); the same flag lets a first Google sign-in create a user (the `signIn` callback in `lib/auth.ts`).
- Rate limits are in-process sliding windows (`server/rate-limit.ts`): sign-in, sign-up, API tokens, chat,
  password reset letters.

## API

Every endpoint is under `/api/v1`, answers JSON and reports errors as `{ "error": "…", "issues"?: […] }`
with 400 / 401 / 403 / 404 / 413 / 429 / 500.

| Area | Endpoints |
|---|---|
| Memories | `GET, POST /memories` · `GET, PATCH, DELETE /memories/:id` · `POST /memories/:id/process` (retry) · `PUT /memories/:id/cover` · `GET /memories/:id/related` · `POST /memories/bulk` · `GET /assets/:id` · `GET /preview?url=` |
| Search | `GET /search` · `GET, POST, DELETE /search/recent` |
| Organizing | `/collections`, `/collections/:id`, `/collections/:id/export` (Markdown) · `/smart-collections` · `/tags`, `/tags/:name`, `/tags/:name/merge` · `/tag-suggestions` · `/categories` · `/contacts`, `/contacts/:id`, `/contacts/sync` |
| To-do and shopping | `GET /todos` · `GET /todos/calendar` · `GET /shopping` |
| AI | `POST /chat` (SSE) · `GET /chat` (a conversation's history) · `POST /answers` · `POST /answers/:id/refresh` · `POST /ai/reindex` · `GET /ai/status` |
| Account | `GET, PATCH, DELETE /me` · `POST /me/password` · `GET, POST, DELETE /me/avatar` · `GET, PATCH /settings` · `GET, POST /tokens` · `DELETE /tokens/:id` · `DELETE /tokens/current` · `POST /auth/device` |
| Telegram | `GET, DELETE /telegram` · `POST /telegram/code` · `/telegram/bot/*` (the bot only, with `TELEGRAM_BOT_SECRET`) |

Outside `/api/v1`: `/api/auth/*` (Auth.js), `/api/session/end`, `/api/health` (database check, used by the
Docker healthcheck).

## Database

`prisma/schema.prisma` describes the tables; the parts Prisma can't express — the generated `searchVector`
column, its GIN index, the HNSW index on `chunks.embedding`, triggers that keep `tagNames` in sync — are
SQL in `prisma/migrations`. Create migrations with `npm run db:migration -- <name>` so those parts aren't
dropped.
