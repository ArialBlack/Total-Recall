import type { Config } from './config';

/**
 * Total Recall's bot API: /api/v1/telegram/bot/*, authorised by the shared secret.
 * The server acts as the user the chat is linked to.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

/** The same body as POST /api/v1/memories (the chat id is added here) */
export interface MemoryInput {
  kind: 'note' | 'link' | 'image' | 'file';
  text?: string;
  url?: string;
  note?: string;
}

export interface Upload {
  name: string;
  type: string;
  data: Uint8Array;
}

export interface LinkInput {
  code: string;
  chatId: string;
  telegramUserId: string;
  username?: string;
  firstName?: string;
}

export type ChatStatus = { linked: false } | { linked: true; name: string };

export function createApi(config: Pick<Config, 'apiUrl' | 'secret'>) {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${config.apiUrl}/api/v1/telegram/bot/${path}`, {
        ...init,
        headers: { 'X-Bot-Secret': config.secret, ...init.headers },
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      console.error(`[api] ${path}:`, e);
      throw new ApiError('Can’t reach Total Recall right now — try again in a minute.', 0);
    }
    const body = (await res.json().catch(() => ({}))) as { error?: unknown };
    if (res.status === 401 || res.status === 503) {
      console.error(`[api] ${path}: ${res.status} — is TELEGRAM_BOT_SECRET the same on the bot and the server?`);
      throw new ApiError('Total Recall didn’t accept the bot: its secret doesn’t match the server’s.', res.status);
    }
    if (!res.ok) throw new ApiError(typeof body.error === 'string' ? body.error : `Total Recall answered ${res.status}.`, res.status);
    return body as T;
  }

  const json = (data: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  return {
    link: (input: LinkInput) => call<{ name: string }>('link', json(input)),

    chat: (chatId: string) => call<ChatStatus>(`chat?chatId=${encodeURIComponent(chatId)}`),

    /** Files go as multipart: an album is one memory with several photos */
    save(chatId: string, input: MemoryInput, files: Upload[] = []) {
      const data = { chatId, ...input };
      if (!files.length) return call<{ id: string }>('memories', json(data));
      const form = new FormData();
      form.append('data', JSON.stringify(data));
      for (const f of files) form.append('files', new Blob([new Uint8Array(f.data)], { type: f.type }), f.name);
      return call<{ id: string }>('memories', { method: 'POST', body: form });
    },
  };
}

export type Api = ReturnType<typeof createApi>;
