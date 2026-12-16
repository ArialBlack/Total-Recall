import 'server-only';
import { prisma } from '@/lib/prisma';
import { mergeCategories } from '@/ui/lib/categories';

/** The standard categories plus the ones the user's memories already have */
export async function listCategories(userId: string): Promise<string[]> {
  const rows = await prisma.memory.findMany({
    where: { userId, category: { not: null } },
    distinct: ['category'],
    select: { category: true },
    take: 500,
  });
  return mergeCategories(rows.map((r) => r.category!));
}

/** The category as the list spells it ("travel" → "Travel"); a new one is kept, trimmed */
export function canonicalCategory(name: string, known: string[]): string | null {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!clean) return null;
  return known.find((k) => k.toLowerCase() === clean.toLowerCase()) ?? clean;
}
