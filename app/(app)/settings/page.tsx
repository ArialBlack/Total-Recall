import { requireUserId } from '@/lib/session';
import { getProfile } from '@/server/services/account';
import { aiStatus } from '@/server/services/ai-status';
import { listTokens } from '@/server/services/api-tokens';
import { getAppData } from '@/server/services/app-data';
import { getSettings } from '@/server/services/settings';
import { telegramStatus } from '@/server/services/telegram';
import { SettingsScreen } from '@/ui/screens/SettingsScreen';

export const metadata = { title: 'Settings · Total Recall' };

export default async function SettingsPage() {
  const userId = await requireUserId();
  const [data, settings, index, tokens, telegram, profile] = await Promise.all([
    getAppData(userId),
    getSettings(userId),
    aiStatus(userId),
    listTokens(userId),
    telegramStatus(userId),
    getProfile(userId),
  ]);
  return <SettingsScreen data={data} settings={settings} aiStatus={index} telegram={telegram} tokens={tokens} profile={profile} />;
}
