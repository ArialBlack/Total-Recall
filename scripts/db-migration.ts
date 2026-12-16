/**
 * A new Prisma migration without false changes.
 *
 *   npm run db:migration -- <name>     # then check the SQL and apply it: npm run db:migrate
 *
 * Prisma 5 can't describe HNSW and GIN indexes or the generated column memories.searchVector,
 * so `prisma migrate dev` always tries to drop them. Never run `prisma migrate dev` without
 * --create-only. This script creates the migration with --create-only and cuts those statements;
 * `prisma migrate deploy` applies it.
 */
import { execFileSync } from 'child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import path from 'path';

const IGNORED = [
  /DROP INDEX "chunks_embedding_idx"/,
  /DROP INDEX "memories_searchVector_idx"/,
  /ALTER TABLE "memories" ALTER COLUMN "searchVector" DROP DEFAULT/,
];

const name = process.argv[2];
if (!name) {
  console.error('Usage: npm run db:migration -- <name>');
  process.exit(1);
}

const dir = path.join(process.cwd(), 'prisma', 'migrations');
const before = new Set(readdirSync(dir));
execFileSync('npx', ['prisma', 'migrate', 'dev', '--create-only', '--name', name], { stdio: 'inherit' });
const created = readdirSync(dir).filter((d) => !before.has(d));
if (created.length !== 1) {
  console.log('No new migration.');
  process.exit(0);
}

const file = path.join(dir, created[0], 'migration.sql');
const blocks = readFileSync(file, 'utf8').split(/\n{2,}/);
const kept = blocks.filter((b) => !IGNORED.some((re) => re.test(b)));
const hasSql = kept.some((b) => b.split('\n').some((l) => l.trim() && !l.trim().startsWith('--')));

if (!hasSql) {
  rmSync(path.join(dir, created[0]), { recursive: true });
  console.log('No schema changes (only indexes Prisma cannot see): the migration was removed.');
} else {
  writeFileSync(file, kept.join('\n\n'));
  console.log(`Created prisma/migrations/${created[0]}/migration.sql — check the SQL and apply it: npm run db:migrate`);
}
