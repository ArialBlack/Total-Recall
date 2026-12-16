import { notFound } from 'next/navigation';
import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { isSmartId, smartCollection, smartTitles } from '@/server/services/collections';
import { listMemories, memoryCounts } from '@/server/services/memories';
import { FeedScreen } from '@/ui/screens/FeedScreen';

/** A smart collection (Unsorted, Unread links, Photos this year, Documents): a filtered feed */
export default async function SmartCollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const [userId, { id }] = await Promise.all([requireUserId(), params]);
  if (!isSmartId(id)) notFound();
  const { title, query } = await smartCollection(userId, id);
  const [data, page, counts] = await Promise.all([getAppData(userId), listMemories(userId, query), memoryCounts(userId, query)]);
  return (
    <FeedScreen
      data={data}
      memories={page.items}
      nextCursor={page.nextCursor}
      counts={counts}
      query={query}
      title={title}
      active="collections"
    />
  );
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `${isSmartId(id) ? smartTitles[id] : 'Collection'} · Total Recall` };
}
