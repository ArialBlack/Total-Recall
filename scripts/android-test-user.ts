/**
 * A throwaway user for the Android app's tests on a device (android/scripts/device-test.sh).
 *
 *   DATABASE_URL=… tsx scripts/android-test-user.ts create        → JSON { id, email, password, tokens: [a, b] }
 *   DATABASE_URL=… tsx scripts/android-test-user.ts delete <id>   → removes that user (only an @e2e.local one)
 *
 * Its memories are deleted through the API first (that removes their files); this deletes the rows.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createPasswordUser } from '../server/services/users';

const TEST_DOMAIN = '@e2e.local';

async function token(prisma: PrismaClient, userId: string, name: string) {
  const value = `tr_${randomBytes(32).toString('base64url')}`;
  await prisma.apiToken.create({
    data: { userId, name, client: 'android', tokenHash: createHash('sha256').update(value).digest('hex'), prefix: value.slice(0, 9) },
  });
  return value;
}

async function main() {
  const [command, id] = process.argv.slice(2);
  const prisma = new PrismaClient();
  try {
    if (command === 'create') {
      const email = `android-${randomUUID().slice(0, 8)}${TEST_DOMAIN}`;
      const password = randomBytes(12).toString('base64url');
      const user = await createPasswordUser(prisma, { email, password, name: 'Android Tester' });
      const tokens = [await token(prisma, user.id, 'Android · test'), await token(prisma, user.id, 'Android · sign-out test')];
      console.log(JSON.stringify({ id: user.id, email, password, tokens }));
    } else if (command === 'delete' && id) {
      const user = await prisma.user.findUnique({ where: { id }, select: { email: true } });
      if (!user) return;
      if (!user.email?.endsWith(TEST_DOMAIN)) throw new Error(`Refusing to delete ${user.email}: not a test user`);
      await prisma.user.delete({ where: { id } });
      console.log(`deleted ${user.email}`);
    } else {
      throw new Error('Usage: android-test-user.ts create | delete <id>');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
