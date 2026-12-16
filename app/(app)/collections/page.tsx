import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { listCollectionsWithCovers, smartCollections } from '@/server/services/collections';
import { CollectionsScreen } from '@/ui/screens/CollectionsScreen';

export const metadata = { title: 'Collections · Total Recall' };

export default async function CollectionsPage() {
  const userId = await requireUserId();
  const [data, collections, smart] = await Promise.all([getAppData(userId), listCollectionsWithCovers(userId), smartCollections(userId)]);
  return <CollectionsScreen data={data} collections={collections} smart={smart} />;
}
