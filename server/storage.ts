import 'server-only';
import { randomUUID } from 'crypto';
import { createReadStream } from 'fs';
import { mkdir, readFile, rm, stat, unlink, writeFile } from 'fs/promises';
import path from 'path';
import { Readable } from 'stream';

/**
 * File storage. Keys are paths relative to UPLOAD_DIR ("<userId>/<memoryId>/<file>").
 * Local disk for now; the interface stays the same for S3-compatible storage.
 */
export interface Storage {
  /** File as a web stream, or null if there is no such file */
  read(key: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null>;
  /** The whole file (processing: parsers, sharp) */
  readBuffer(key: string): Promise<Buffer | null>;
  write(key: string, data: Buffer): Promise<void>;
  remove(key: string): Promise<void>;
  /** Every file of one user (the "<userId>/" folder) — deleting the account */
  removeUserFiles(userId: string): Promise<void>;
}

/** Key for a new file of a memory */
export const assetKey = (m: { userId: string; id: string }, ext: string) => `${m.userId}/${m.id}/${randomUUID()}.${ext}`;

function root() {
  return path.resolve(process.env.UPLOAD_DIR || './uploads');
}

/** Absolute path inside UPLOAD_DIR; null for keys that try to leave it */
export function localPath(key: string): string | null {
  const base = root();
  const abs = path.resolve(base, key);
  return abs.startsWith(base + path.sep) ? abs : null;
}

function mustResolve(key: string) {
  const abs = localPath(key);
  if (!abs) throw new Error(`Bad storage key: ${key}`);
  return abs;
}

export const storage: Storage = {
  async read(key) {
    const abs = localPath(key);
    const st = abs ? await stat(abs).catch(() => null) : null;
    if (!abs || !st?.isFile()) return null;
    return { stream: Readable.toWeb(createReadStream(abs)) as ReadableStream<Uint8Array>, size: st.size };
  },
  async readBuffer(key) {
    const abs = localPath(key);
    if (!abs) return null;
    return readFile(abs).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
  },
  async write(key, data) {
    const abs = mustResolve(key);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, data);
  },
  async remove(key) {
    const abs = localPath(key);
    if (abs)
      await unlink(abs).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e;
      });
  },
  async removeUserFiles(userId) {
    // Only a user id (cuid) names a folder here: never "", ".", "..", a path or the root itself
    if (!/^[a-z0-9]{20,40}$/i.test(userId)) throw new Error(`Not a user id: ${userId}`);
    const abs = localPath(userId);
    if (!abs || path.dirname(abs) !== root()) throw new Error(`Bad user folder: ${userId}`);
    await rm(abs, { recursive: true, force: true });
  },
};
