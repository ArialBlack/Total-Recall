import { requireUserId } from '@/lib/session';
import { getAppData } from '@/server/services/app-data';
import { listTags, tagSuggestions } from '@/server/services/tags';
import { TagsScreen } from '@/ui/screens/TagsScreen';

export const metadata = { title: 'Tags · Total Recall' };

export default async function TagsPage({ searchParams }: { searchParams: Promise<{ tag?: string }> }) {
  const userId = await requireUserId();
  const [data, tags, suggested, { tag }] = await Promise.all([getAppData(userId), listTags(userId), tagSuggestions(userId), searchParams]);
  return <TagsScreen data={data} tags={tags} suggested={suggested} initialTag={tag && tags.some((t) => t.name === tag) ? tag : undefined} />;
}
