import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { listMemories, memoryCounts } from '@/server/services/memories';
import { FeedScreen } from '@/ui/screens/FeedScreen';
import type { MemoryQuery } from '@/ui/types';

export const metadata = { title: 'Favorites · Total Recall' };

export default async function FavoritesPage() {
  const userId = await requireUserId();
  const query: MemoryQuery = { favorite: true };
  const [data, page, counts] = await Promise.all([getAppData(userId), listMemories(userId, query), memoryCounts(userId, query)]);
  return (
    <FeedScreen
      data={data}
      memories={page.items}
      nextCursor={page.nextCursor}
      counts={counts}
      query={query}
      title="Favorites"
      active="favorites"
    />
  );
}