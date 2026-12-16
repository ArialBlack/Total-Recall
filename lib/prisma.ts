import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
    // Our interactive transactions are a few statements, but under load (a busy pool, lock waits)
    // the 2 s / 5 s defaults turned a save into a 500
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
