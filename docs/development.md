# Development

## Setup

The dev server runs on the host, the database in Docker:

```bash
npm install
cp .env.example .env.local           # DATABASE_URL already points at localhost:7432
docker compose up -d db              # PostgreSQL + pgvector for development (data in ./data/)
npm run db:migrate                   # backs up the dev database, then prisma migrate deploy
npm run dev                          # http://localhost:3001
npm run storybook                    # the UI kit and every screen with demo data, :6006
```

Create a user with `npm run user:create -- --email … --password …` (see [self-hosting](self-hosting.md)).

## Database migrations

Changing `prisma/schema.prisma`: create migrations with `npm run db:migration -- <name>`, never with
`prisma migrate dev` alone. Prisma 5 can't describe the HNSW, GIN and generated-column parts of the schema
and would drop them; the script cuts those statements out. Then apply with `npm run db:migrate`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | dev server on :3001 |
| `npm run storybook` | Storybook on :6006 |
| `npm run lint` | ESLint over the app, the extension, the bot, scripts and tests |
| `npx tsc --noEmit` | type check |
| `npm run build` / `npm start` | production build and server |
| `npm run backup` / `npm run restore <file>` | dump and restore the dev database (`./backups/`) |
| `npm run migrate:v2` | one-off backfill after moving a v1 database to the v2 schema |

## Tests

End-to-end tests use Playwright and a deterministic fake AI provider, so no keys are needed and nothing is
billed. Each test creates its own user.

```bash
npm run test:e2e                     # builds, serves on :3002 with its own database (total_recall_test)
npm run test:e2e:docker              # the same against the production image (docker-compose.e2e.yml)
npx playwright test --project=db     # the data layer only: schema, search, pgvector, migrations
```

## Project layout

```
app/              Next.js App Router: pages, /api/v1 (REST), auth and health routes
ui/               UI kit and screens (also run in Storybook); ui/types.ts is the view-model contract
server/services/  the data layer behind the API
server/jobs/      background jobs on pg-boss: processing captured memories, AI enrichment and indexing
server/ai/        AI providers: Anthropic, Voyage, Tavily, vision-cpu, and the fake one for tests
server/extract/   reading pages, photos and documents
lib/              Auth.js setup, Prisma client, session helpers
prisma/           schema and migrations
e2e/              Playwright tests
chrome-extension/ the browser extension
android/          the Android app (Kotlin, Compose; its own Gradle project, see docs/android.md)
telegram-bot/     the Telegram bot
vision-cpu/       Florence-2 on CPU, the fallback for photo descriptions
scripts/          users, migrations, database backups
docs/             documentation and README screenshots
```

See [architecture.md](architecture.md) for how the parts fit together and the API.
