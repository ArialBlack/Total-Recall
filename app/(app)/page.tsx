import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { feedStats, listMemories, memoryCounts } from '@/server/services/memories';
import { getSettings } from '@/server/services/settings';
import { FeedScreen } from '@/ui/screens/FeedScreen';

export default async function FeedPage() {
  const userId = await requireUserId();
  const [data, page, counts, stats, settings] = await Promise.all([
    getAppData(userId),
    listMemories(userId),
    memoryCounts(userId),
    feedStats(userId),
    getSettings(userId),
  ]);
  return (
    <FeedScreen
      data={data}
      memories={page.items}
      nextCursor={page.nextCursor}
      counts={counts}
      stats={stats}
      query={{}}
      initialView={settings.feedView}
    />
  );
}
