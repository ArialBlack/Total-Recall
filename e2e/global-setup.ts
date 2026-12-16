import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { createPasswordUser } from '../server/services/users';
import { E2E_ADMIN_URL, E2E_DATABASE_URL, E2E_DB_NAME, TEST_USER } from './env';

/**
 * Fresh state for every run: create the test DB if needed, apply migrations,
 * wipe all tables and seed the test user with a couple of collections.
 */
export default async function globalSetup() {
  const admin = new PrismaClient({ datasourceUrl: E2E_ADMIN_URL });
  try {
    const exists = await admin.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${E2E_DB_NAME}`;
    if (exists.length === 0) await admin.$executeRawUnsafe(`CREATE DATABASE "${E2E_DB_NAME}"`);
  } finally {
    await admin.$disconnect();
  }

  execSync('npx prisma migrate deploy', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL },
  });

  const prisma = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  try {
    await truncateAll(prisma);
    const user = await createPasswordUser(prisma, TEST_USER);
    await prisma.collection.createMany({
      data: [
        { userId: user.id, name: 'Travel', emoji: '🧭', description: 'Places and routes' },
        { userId: user.id, name: 'Recipes', emoji: '🍋' },
      ],
    });
  } finally {
    await prisma.$disconnect();
  }
}

async function truncateAll(prisma: PrismaClient) {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
