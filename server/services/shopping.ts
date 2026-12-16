import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { MemoryQuery, ShoppingSummary } from '@/ui/types';
import { whereFor } from './memories';

/**
 * The shopping list over products matching `query` (the feed's Products chip, a collection…).
 * Bought = the to-do is done; everything else is to buy, also a product without a to-do.
 * `contactId` narrows the counts and totals; the recipients are always over the whole set.
 */
export async function shoppingSummary(userId: string, query: MemoryQuery = {}): Promise<ShoppingSummary> {
  const products = whereFor(userId, { ...query, kind: 'product' });
  const everyone = whereFor(userId, { ...query, kind: 'product', contactId: undefined });
  const [toBuy, bought, prices, recipients] = await Promise.all([
    prisma.memory.count({ where: { ...products, todoDone: false } }),
    prisma.memory.count({ where: { ...products, todoDone: true } }),
    prisma.memory.findMany({
      where: { ...products, todoDone: false, price: { not: null } },
      select: { price: true, currency: true, quantity: true },
    }),
    prisma.memoryContact.groupBy({
      by: ['contactId'],
      where: { memory: { ...everyone, todoDone: false } },
      _count: { _all: true },
    }),
  ]);

  // Decimal sums: no float drift in money
  const sums = new Map<string, Prisma.Decimal>();
  for (const p of prices) {
    const cur = p.currency ?? 'USD';
    sums.set(cur, (sums.get(cur) ?? new Prisma.Decimal(0)).plus(p.price!.times(p.quantity ?? 1)));
  }
  return {
    toBuy,
    bought,
    totals: Object.fromEntries(
      [...sums].sort(([a], [b]) => a.localeCompare(b)).map(([cur, v]) => [cur, v.toDecimalPlaces(2).toNumber()]),
    ),
    recipients: recipients
      .map((r) => ({ contactId: r.contactId, toBuy: r._count._all }))
      .sort((a, b) => b.toBuy - a.toBuy || a.contactId.localeCompare(b.contactId)),
  };
}
