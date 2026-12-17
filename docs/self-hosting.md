# Self-hosting

Total Recall runs as one Docker image next to PostgreSQL with pgvector. Everything except the database and
the auth secret is optional.

## Quick start with Docker Compose

Needs Docker with Compose, and Node.js 22.12+ for the one-off user command.

```bash
git clone https://github.com/ArialBlack/Total-Recall.git
cd Total-Recall
cp .env.example .env.local          # set NEXTAUTH_SECRET; AI keys, Google, SMTP and Telegram are optional
docker compose -f docker-compose.local.yml up -d --build
```

This runs the production image on http://localhost:3000 with PostgreSQL 18 + pgvector (on `localhost:7433`),
vision-cpu and [Mailpit](https://mailpit.axllent.org/) (letters the app sends land in the inbox at
http://localhost:8025). Database migrations run when the app starts. vision-cpu is a large image (~3 GB) —
leave it out with `up -d --build db app mailpit` if you don't need it.

Sign-up is closed by default (see [Sign-up](#sign-up)), so create the first user:

```bash
npm install
DATABASE_URL=postgresql://postgres:postgres@localhost:7433/total_recall \
  npm run user:create -- --email you@example.com --password 'at-least-8-chars' --name "Your Name"
```

Check that everything is up: http://localhost:3000/api/health.

```bash
docker compose -f docker-compose.local.yml logs -f app
docker compose -f docker-compose.local.yml down          # add -v to drop its data
```

The Telegram bot is a separate service: see [telegram-bot/README.md](../telegram-bot/README.md).

## Configuration

All settings are environment variables; [.env.example](../.env.example) lists every one with comments, and
[.env.prod.example](../.env.prod.example) is a template for production.

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | PostgreSQL with the `vector` extension (required) |
| `NEXTAUTH_URL` / `AUTH_URL`, `NEXTAUTH_SECRET` | sign-in; the address is also used in links in letters (required) |
| `UPLOAD_DIR` | where uploaded files live (default `./uploads`; use a persistent volume) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in (new accounts from it only while sign-up is open) |
| `REGISTRATION_ENABLED` | `true` opens sign-up for anyone; unset — closed ([Sign-up](#sign-up)) |
| `ANTHROPIC_API_KEY`, `AI_MODEL`, `AI_CHAT_MODEL` | summaries, tags, categories, photo descriptions, chat (Claude Haiku 5.5 by default) |
| `VOYAGE_API_KEY`, `EMBEDDING_MODEL` | search by meaning and related memories (`voyage-4`, 1024 dimensions) |
| `AI_MIN_SIMILARITY`, `AI_RELATED_SIMILARITY` | similarity thresholds for search by meaning and Related |
| `TAVILY_KEY` | web search in the chat |
| `VISION_CPU_URL` | describes photos the model declined ([vision-cpu](../vision-cpu/README.md)) |
| `SMTP_URL`, `MAIL_FROM` | "Forgot password" letters; without them the link is hidden |
| `TELEGRAM_BOT_SECRET`, `TELEGRAM_BOT_USERNAME` | the [Telegram bot](../telegram-bot/README.md) |
| `AI_PROVIDER` | `anthropic` (default), `fake` (tests) or `off` |
| `WORKERS` | `off` stops this process from running background jobs |

Each AI part works on its own: without Voyage search stays word-based, without Claude memories are saved
without summaries, and so on.

## Sign-up

By default a server is private: there is no sign-up form, and a Google account can sign in only if a
user with its email already exists. Create users with `npm run user:create` (above); against a server
in Docker, run it with that database's `DATABASE_URL`.

To let anyone create an account, set `REGISTRATION_ENABLED=true`. Then:

- the sign-in page links to **Create one** (`/register`: name, email and a password of 8+ characters);
  the new account is signed in right away, also when it was made from the Android app's sign-in;
- a first Google sign-in creates an account too;
- sign-ups are limited to 10 an hour from one address and 50 an hour in total.

Set it back (or remove it) to close sign-up again: existing accounts keep working, and `/register` is a
404. The value is read on every request — restart the app, no rebuild needed.

## Backups

Everything lives in two places: the PostgreSQL database and the upload directory. Back up both (`pg_dump`
and a copy of `UPLOAD_DIR`). Vectors can always be rebuilt: Settings → Your data → Reindex everything.
