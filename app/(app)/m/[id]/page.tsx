import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { listCategories } from '@/server/services/categories';
import { relatedMemories } from '@/server/services/search';
import { getMemory, memoryChat } from '@/server/services/memories';
import { MemoryScreen } from '@/ui/screens/MemoryScreen';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [userId, { id }] = await Promise.all([requireUserId(), params]);
  const memory = await getMemory(userId, id);
  return { title: memory ? `${memory.title} · Total Recall` : 'Not found · Total Recall' };
}

export default async function MemoryPage({ params }: Props) {
  const [userId, { id }] = await Promise.all([requireUserId(), params]);
  const [data, memory, chat, categories, related] = await Promise.all([
    getAppData(userId),
    getMemory(userId, id),
    memoryChat(userId, id),
    listCategories(userId),
    // Without embeddings (or with them down) the page still opens
    relatedMemories(userId, id).catch((e) => {
      console.warn('[memory] related', e instanceof Error ? e.message : e);
      return [];
    }),
  ]);
  if (!memory) notFound();
  return (
    <MemoryScreen key={`${memory.id}:${memory.status}`} data={data} memory={memory} related={related} chat={chat} categories={categories} />
  );
}