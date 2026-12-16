import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SettingsScreen } from './SettingsScreen';
import { appData, desktop, mobile } from './story-helpers';

const meta: Meta<typeof SettingsScreen> = {
  title: 'Screens/Settings',
  component: SettingsScreen,
  args: { data: appData },
};
export default meta;
type Story = StoryObj<typeof SettingsScreen>;

export const Desktop: Story = { globals: desktop };
export const DesktopDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
export const TelegramNotLinked: Story = { globals: desktop, args: { telegram: { enabled: true, bot: 'TotalRecallBot', linked: false } } };
export const TelegramLinkCode: Story = {
  globals: desktop,
  args: {
    telegram: { enabled: true, bot: 'TotalRecallBot', linked: false },
    telegramCode: { code: 'K7P2QX9M', expiresAt: '2099-01-01T00:00:00Z', bot: 'TotalRecallBot', link: '#' },
  },
};
export const TelegramNotSetUp: Story = { globals: desktop, args: { telegram: { enabled: false, linked: false } } };
export const NoApiTokens: Story = { globals: desktop, args: { tokens: [] } };
/** An account from Google without a password: "Set a password", no password to delete */
export const GoogleWithoutPassword: Story = {
  globals: desktop,
  args: { profile: { ...appData.user, hasPassword: false, google: true, mail: true } },
};
