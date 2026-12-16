import { notFound } from 'next/navigation';
import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { collectionStats } from '@/server/services/collections';
import { listMemories } from '@/server/services/memories';
import { CollectionScreen } from '@/ui/screens/CollectionScreen';

export default async function CollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const [userId, { id }] = await Promise.all([requireUserId(), params]);
  const data = await getAppData(userId);
  const collection = data.collections.find((c) => c.id === id);
  if (!collection) notFound();
  const [page, stats] = await Promise.all([listMemories(userId, { collectionId: id }), collectionStats(userId, id)]);
  // Other memories in it (added in the dialog or elsewhere): start the list over from the server's data.
  // Header edits (name, emoji, description) keep the screen — its open menus, selection and loaded pages.
  const members = `${stats.counts.all ?? 0}:${page.items.map((m) => m.id).join(',')}`;
  return (
    <CollectionScreen
      key={`${collection.id}:${members}`}
      data={data}
      collection={collection}
      memories={page.items}
      nextCursor={page.nextCursor}
      stats={stats}
    />
  );
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const [userId, { id }] = await Promise.all([requireUserId(), params]);
  const c = (await getAppData(userId)).collections.find((x) => x.id === id);
  return { title: c ? `${c.name} · Total Recall` : 'Collection · Total Recall' };
}
