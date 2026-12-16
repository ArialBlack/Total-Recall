/**
 * Create (or reset the password of) a local email + password user — no Google needed.
 *
 *   npm run user:create -- --email me@example.com --password secret123 [--name "Me"] [--allow-weak]
 *
 * --allow-weak skips the 8-character minimum (local development only).
 * Uses DATABASE_URL from the environment (.env.local is not read by tsx: pass it explicitly).
 */
import { PrismaClient } from '@prisma/client';
import { createPasswordUser } from '../server/services/users';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email');
  const password = arg('password');
  if (!email || !password) {
    console.error('Usage: npm run user:create -- --email <email> --password <password> [--name <name>]');
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const allowWeak = process.argv.includes('--allow-weak');
    if (allowWeak && process.env.NODE_ENV === 'production') throw new Error('--allow-weak is for local development only');
    const user = await createPasswordUser(prisma, { email, password, name: arg('name'), allowWeak });
    console.log(`OK: ${user.email} (${user.id})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
