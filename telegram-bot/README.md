# Total Recall Telegram bot

Send the bot a link, a note, a photo, an album or a file in a private chat, and it becomes a memory in
your Total Recall feed. The bot replies with a link to the saved memory.

| You send | You get |
|---|---|
| a link | a link memory; the words around it become its note |
| text | a note |
| a photo or an album | one memory with all the photos; the caption is its note |
| a file (PDF, Word, a picture…) up to 20 MB | a file memory |

Commands: `/start <code>` connects the chat, `/status` shows the account, `/help` lists the above.

## How it connects

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Pick a shared secret (`openssl rand -hex 32`) and give the app `TELEGRAM_BOT_SECRET` (the secret) and
   `TELEGRAM_BOT_USERNAME` (the bot's @username without the @).
3. In Total Recall open **Settings → Integrations → Telegram → Connect**: the one-time code (or the
   `t.me/<bot>?start=<code>` link) links your chat to your account.

The bot calls the app's `/api/v1/telegram/bot/*` endpoints with the shared secret; it has no database of
its own.

## Running

With the rest of the stack (reads the root `.env.local`: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_SECRET`,
`TELEGRAM_BOT_USERNAME`):

```bash
docker compose -f docker-compose.local.yml --profile telegram up -d --build
```

On its own:

```bash
cd telegram-bot
npm install
cp .env.example .env        # TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_SECRET, API_URL
npm run dev                 # or: npm run build && npm start
```

| Variable | Meaning |
|---|---|
| `TELEGRAM_BOT_TOKEN` | the token from @BotFather (required) |
| `TELEGRAM_BOT_SECRET` | the same value as on the server (required) |
| `API_URL` | where the bot reaches Total Recall (default `http://localhost:3000`) |
| `APP_URL` | where people open Total Recall, for links in replies (default `API_URL`) |
| `TELEGRAM_API_ROOT` | another Bot API server, e.g. a local one (default `https://api.telegram.org`) |
| `ALBUM_WAIT_MS` | how long to wait for the rest of an album (default 1500) |

The bot uses long polling, answers in private chats only and is built with [grammY](https://grammy.dev/).
`e2e/telegram-bot.spec.ts` runs it against a fake Telegram API.
