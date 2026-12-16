import { Bot } from 'grammy';
import type { Message } from 'grammy/types';
import { ApiError, createApi, type MemoryInput, type Upload } from './api';
import type { Config } from './config';
import { MAX_DOWNLOAD, documentKind, fromText, photoName } from './capture';

const CONNECT_HOW =
  'To connect your account, open Settings → Integrations → Telegram bot in Total Recall, press Connect and tap the bot link — or send me /start with the code shown there.';

export const TEXTS = {
  welcome: `Hi! I save what you send me to Total Recall: links, notes, photos, albums and files.\n\n${CONNECT_HOW}`,
  notConnected: `This chat isn’t connected to Total Recall yet.\n\n${CONNECT_HOW}`,
  connected: (name: string) =>
    `Connected — hi, ${name}! Send me links, notes, photos, albums and files: each one becomes a memory in your feed.`,
  status: (name: string) => `This chat saves to Total Recall as ${name}.`,
  help: [
    'Send me:',
    '• a link — the words around it become its note',
    '• text — a note',
    '• a photo or an album — one memory, the caption is its note',
    '• a file (PDF, Word, a picture…) — up to 20 MB',
    '',
    '/status — which account this chat saves to',
    '/start <code> — connect with a code from Settings → Integrations',
  ].join('\n'),
  unknownCommand: 'I don’t know that command — /help lists what I can do.',
  unsupported: 'I can’t save this kind of message yet — send a link, text, a photo, an album or a file.',
  failed: 'Something went wrong — try again in a minute.',
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The bot: private chats only. Every message becomes a memory of the chat's user; the photos
 * of an album (Telegram sends them one by one with a media_group_id) are gathered into one.
 */
export function createBot(config: Config) {
  const bot = new Bot(config.token, { client: { apiRoot: config.telegramApiRoot } });
  const api = createApi(config);
  const pm = bot.chatType('private');

  const errorText = (e: unknown) => {
    if (e instanceof ApiError) return e.message;
    console.error('[bot]', e);
    return TEXTS.failed;
  };

  const reply = (chatId: number, replyTo: number, text: string) =>
    bot.api
      .sendMessage(chatId, text, {
        reply_parameters: { message_id: replyTo, allow_sending_without_reply: true },
        link_preview_options: { is_disabled: true },
      })
      .catch((e) => console.error('[bot] reply:', e));

  async function download(fileId: string, size?: number) {
    if (size && size > MAX_DOWNLOAD) throw new ApiError('Telegram lets bots download files up to 20 MB — this one is bigger.', 413);
    const file = await bot.api.getFile(fileId);
    if (!file.file_path) throw new ApiError('Telegram didn’t hand over the file — try sending it again.', 0);
    const res = await fetch(`${config.telegramApiRoot}/file/bot${config.token}/${file.file_path}`, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new ApiError('Telegram didn’t hand over the file — try sending it again.', 0);
    return new Uint8Array(await res.arrayBuffer());
  }

  /** The file of a photo (the largest size) or a document */
  async function fileOf(m: Message, index = 0): Promise<Upload> {
    if (m.photo?.length) {
      const best = m.photo[m.photo.length - 1];
      return { name: photoName(index), type: 'image/jpeg', data: await download(best.file_id, best.file_size) };
    }
    const d = m.document!;
    return { name: d.file_name || 'file', type: d.mime_type || 'application/octet-stream', data: await download(d.file_id, d.file_size) };
  }

  /** Saves and answers under the message: "Saved … ✓" with a link, or what went wrong */
  async function save(chatId: number, replyTo: number, what: string, build: () => Promise<[MemoryInput, Upload[]]>) {
    try {
      const [input, files] = await build();
      const memory = await api.save(String(chatId), input, files);
      await reply(chatId, replyTo, `Saved ${what} ✓\n${config.appUrl}/m/${memory.id}`);
    } catch (e) {
      await reply(chatId, replyTo, errorText(e));
    }
  }

  const caption = (m: Message) => m.caption?.trim() || undefined;
  const isPicture = (m: Message) => !!m.photo?.length || (!!m.document && documentKind(m.document.mime_type) === 'image');

  /* ───────────── Albums ───────────── */

  const albums = new Map<string, { chatId: number; items: Message[]; timer?: NodeJS.Timeout }>();

  function collect(m: Message) {
    const id = m.media_group_id!;
    const album = albums.get(id) ?? { chatId: m.chat.id, items: [] };
    album.items.push(m);
    clearTimeout(album.timer);
    album.timer = setTimeout(() => {
      albums.delete(id);
      saveAlbum(album.chatId, album.items).catch((e) => console.error('[bot] album:', e));
    }, config.albumWaitMs);
    albums.set(id, album);
  }

  /** The pictures → one image memory; documents → a file memory each; the rest is skipped */
  async function saveAlbum(chatId: number, items: Message[]) {
    items.sort((a, b) => a.message_id - b.message_id);
    const pictures = items.filter(isPicture);
    const files = items.filter((m) => m.document && !isPicture(m));
    const skipped = items.length - pictures.length - files.length;
    const first = items[0].message_id;
    if (pictures.length) {
      const note = pictures.map(caption).find(Boolean) ?? items.map(caption).find(Boolean);
      await save(chatId, pictures[0].message_id, plural(pictures.length, 'photo', 'photos'), async () => [
        { kind: 'image', note },
        await Promise.all(pictures.map((m, i) => fileOf(m, i))),
      ]);
    }
    for (const m of files) {
      await save(chatId, m.message_id, 'the file', async () => [{ kind: 'file', note: caption(m) }, [await fileOf(m)]]);
    }
    if (skipped) await reply(chatId, first, `${plural(skipped, 'item', 'items')} of the album skipped: I can’t save videos or audio yet.`);
  }

  /* ───────────── Commands ───────────── */

  pm.command('start', async (ctx) => {
    const code = ctx.match.trim();
    try {
      if (!code) {
        const chat = await api.chat(String(ctx.chat.id));
        await ctx.reply(chat.linked ? TEXTS.status(chat.name) : TEXTS.welcome);
        return;
      }
      const { name } = await api.link({
        code,
        chatId: String(ctx.chat.id),
        telegramUserId: String(ctx.from.id),
        username: ctx.from.username,
        firstName: ctx.from.first_name,
      });
      await ctx.reply(TEXTS.connected(name));
    } catch (e) {
      await ctx.reply(errorText(e));
    }
  });

  pm.command('status', async (ctx) => {
    try {
      const chat = await api.chat(String(ctx.chat.id));
      await ctx.reply(chat.linked ? TEXTS.status(chat.name) : TEXTS.notConnected);
    } catch (e) {
      await ctx.reply(errorText(e));
    }
  });

  pm.command('help', (ctx) => ctx.reply(TEXTS.help));

  /* ───────────── Messages ───────────── */

  pm.on('message', async (ctx, next) => {
    if (ctx.message.media_group_id) collect(ctx.message);
    else await next();
  });

  pm.on('message:text', async (ctx) => {
    const m = ctx.message;
    if (m.entities?.some((e) => e.type === 'bot_command' && e.offset === 0)) {
      await reply(m.chat.id, m.message_id, TEXTS.unknownCommand);
      return;
    }
    const input = fromText(m.text, m.entities);
    await save(m.chat.id, m.message_id, input.kind === 'link' ? 'the link' : 'the note', async () => [input, []]);
  });

  pm.on(['message:photo', 'message:document'], async (ctx) => {
    const m = ctx.message;
    const kind = isPicture(m) ? 'image' : 'file';
    await save(m.chat.id, m.message_id, kind === 'image' ? 'the photo' : 'the file', async () => [
      { kind, note: caption(m) },
      [await fileOf(m)],
    ]);
  });

  pm.on('message', (ctx) => reply(ctx.chat.id, ctx.message.message_id, TEXTS.unsupported));

  bot.catch((err) => console.error('[bot]', err.error));

  return bot;
}
