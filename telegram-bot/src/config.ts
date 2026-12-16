export interface Config {
  /** From @BotFather */
  token: string;
  /** Shared with the server (TELEGRAM_BOT_SECRET there too) */
  secret: string;
  /** Where the bot reaches Total Recall, e.g. http://app:3000 inside docker compose */
  apiUrl: string;
  /** Where people open Total Recall: links in the bot's replies */
  appUrl: string;
  /** Another Telegram Bot API server (a local one, or a fake in tests) */
  telegramApiRoot: string;
  /** How long to wait for the rest of an album after its last photo */
  albumWaitMs: number;
}

const trimSlash = (s: string) => s.trim().replace(/\/+$/, '');

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const secret = env.TELEGRAM_BOT_SECRET?.trim() ?? '';
  const missing = [!token && 'TELEGRAM_BOT_TOKEN', !secret && 'TELEGRAM_BOT_SECRET'].filter(Boolean);
  if (missing.length) throw new Error(`Set ${missing.join(' and ')} (see telegram-bot/.env.example)`);
  const apiUrl = trimSlash(env.API_URL || 'http://localhost:3000');
  return {
    token,
    secret,
    apiUrl,
    appUrl: trimSlash(env.APP_URL || apiUrl),
    telegramApiRoot: trimSlash(env.TELEGRAM_API_ROOT || 'https://api.telegram.org'),
    albumWaitMs: Number(env.ALBUM_WAIT_MS) || 1500,
  };
}
