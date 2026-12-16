import { createBot } from './bot';
import { readConfig } from './config';

async function main() {
  const config = readConfig();
  const bot = createBot(config);

  const stop = () => {
    console.log('[bot] stopping');
    void bot.stop();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  await bot.api.setMyCommands([
    { command: 'status', description: 'Which account this chat saves to' },
    { command: 'help', description: 'What I can save' },
    { command: 'start', description: 'Connect with a code from Settings' },
  ]);

  // Long polling: no public address needed
  await bot.start({
    drop_pending_updates: false,
    onStart: (me) => console.log(`[bot] @${me.username} is running; Total Recall at ${config.apiUrl}`),
  });
}

main().catch((e) => {
  console.error('[bot] failed to start:', e);
  process.exit(1);
});
