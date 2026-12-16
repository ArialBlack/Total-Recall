/**
 * The second step of moving to the v2 schema (the first is the SQL migration 20261214180000_v2_memories).
 *
 *   npm run migrate:v2 [-- --dry-run]
 *
 * For every memory file (assets) without dimensions yet:
 *   - checks that the file is in UPLOAD_DIR;
 *   - fills in width / height / mime / size (sharp);
 *   - for photos, takes the capture date from EXIF → memories.capturedAt.
 * Safe to run again: only rows not filled in yet are processed.
 * Prints a summary of the tables at the end — compare it with the counts before the migration.
 */
import { PrismaClient } from '@prisma/client';
import { stat } from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import exifr from 'exifr';

const prisma = new PrismaClient();
const dryRun = process.argv.includes('--dry-run');
const uploadDir = path.resolve(process.env.UPLOAD_DIR || './uploads');

const IMAGE_MIME: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  heif: 'image/heif',
  svg: 'image/svg+xml',
  tiff: 'image/tiff',
};

/** A path from the database → an absolute path inside UPLOAD_DIR (never outside it) */
function resolveUpload(rel: string): string | null {
  const abs = path.resolve(uploadDir, rel);
  return abs.startsWith(uploadDir + path.sep) ? abs : null;
}

async function backfillAssets() {
  const assets = await prisma.asset.findMany({
    where: { width: null, kind: { in: ['image', 'cover'] } },
    select: { id: true, memoryId: true, kind: true, path: true, mime: true, size: true },
  });
  let updated = 0;
  let captured = 0;
  const missing: string[] = [];
  const broken: string[] = [];

  for (const a of assets) {
    const abs = resolveUpload(a.path);
    const st = abs ? await stat(abs).catch(() => null) : null;
    if (!abs || !st?.isFile()) {
      missing.push(a.path);
      continue;
    }
    try {
      const meta = await sharp(abs).metadata();
      // EXIF orientation 5–8: the frame is turned 90°, so width and height swap
      const rotated = (meta.orientation ?? 1) >= 5;
      const width = rotated ? meta.height : meta.width;
      const height = rotated ? meta.width : meta.height;
      const mime = a.mime ?? (meta.format ? IMAGE_MIME[meta.format] : undefined) ?? null;

      let takenAt: Date | null = null;
      if (a.kind === 'image') {
        const exif = await exifr.parse(abs, ['DateTimeOriginal', 'CreateDate']).catch(() => null);
        const d = exif?.DateTimeOriginal ?? exif?.CreateDate;
        if (d instanceof Date && !Number.isNaN(d.getTime())) takenAt = d;
      }

      if (!dryRun) {
        await prisma.asset.update({
          where: { id: a.id },
          data: { width: width ?? null, height: height ?? null, mime, size: a.size ?? st.size },
        });
        if (takenAt) {
          await prisma.memory.updateMany({ where: { id: a.memoryId, capturedAt: null }, data: { capturedAt: takenAt } });
        }
      }
      updated++;
      if (takenAt) captured++;
    } catch (e) {
      broken.push(`${a.path}: ${(e as Error).message}`);
    }
  }

  console.log(`assets: ${assets.length} without dimensions → updated ${updated}, capture date for ${captured}`);
  if (missing.length) console.log(`  file missing (${missing.length}):\n    ${missing.join('\n    ')}`);
  if (broken.length) console.log(`  unreadable (${broken.length}):\n    ${broken.join('\n    ')}`);
}

async function summary() {
  const [users, memories, byKind, byStatus, assets, tags, memoryTags, collections, memoryCollections, chunks, conversations, messages] =
    await Promise.all([
      prisma.user.count(),
      prisma.memory.count(),
      prisma.memory.groupBy({ by: ['kind'], _count: true }),
      prisma.memory.groupBy({ by: ['status'], _count: true }),
      prisma.asset.groupBy({ by: ['kind'], _count: true }),
      prisma.tag.count(),
      prisma.memoryTag.groupBy({ by: ['status'], _count: true }),
      prisma.collection.count(),
      prisma.memoryCollection.count(),
      prisma.chunk.count(),
      prisma.conversation.count(),
      prisma.chatMessage.count(),
    ]);
  const fmt = (rows: { _count: number }[], key: string) =>
    rows.map((r) => `${(r as Record<string, unknown>)[key]} ${r._count}`).join(', ') || '—';
  console.log('\nSummary:');
  console.log(`  users              ${users}`);
  console.log(`  memories           ${memories} (${fmt(byKind, 'kind')}; ${fmt(byStatus, 'status')})`);
  console.log(`  assets             ${fmt(assets, 'kind')}`);
  console.log(`  tags               ${tags}; on memories: ${fmt(memoryTags, 'status')}`);
  console.log(`  collections        ${collections}; memory links ${memoryCollections}`);
  console.log(`  chunks             ${chunks} (vectors appear after reindexing)`);
  console.log(`  conversations      ${conversations}; messages ${messages}`);
}

async function main() {
  console.log(`UPLOAD_DIR = ${uploadDir}${dryRun ? ' (dry run — nothing is written)' : ''}`);
  await backfillAssets();
  await summary();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
