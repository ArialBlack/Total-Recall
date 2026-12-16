import { requireUserId } from '@/lib/session';
import { ai } from '@/server/ai';
import { getAppData } from '@/server/services/app-data';
import { recentSearches } from '@/server/services/search';
import { listTags } from '@/server/services/tags';
import { SearchScreen } from '@/ui/screens/SearchScreen';

export const metadata = { title: 'Search · Total Recall' };

/** Results are loaded by the screen (filters and "Show more" change them without a page load) */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const userId = await requireUserId();
  const [data, recent, tags, { q }] = await Promise.all([getAppData(userId), recentSearches(userId), listTags(userId), searchParams]);
  const query = q?.trim() || undefined;
  // A new ?q (a search typed on the page, "Back", ⌘K) is taken up by the screen: its filters stay
  return (
    <SearchScreen
      data={data}
      query={query}
      recentSearches={recent}
      tags={tags.slice(0, 20)}
      byMeaning={!!ai().embed}
      canAnswer={!!ai().chat}
    />
  );
}
