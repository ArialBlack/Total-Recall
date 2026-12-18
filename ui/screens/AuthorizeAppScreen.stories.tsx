import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AuthorizeAppScreen, type AuthorizeAppScreenProps } from './AuthorizeAppScreen';
import { desktop, mobile } from './story-helpers';

const meta: Meta = { title: 'Screens/Authorize app (OAuth)' };
export default meta;
type Story = StoryObj;

const base: AuthorizeAppScreenProps = { appName: 'Claude', returnHost: 'claude.ai', account: 'alex@example.com', denyHref: '#' };

export const Ask: Story = { globals: desktop, render: () => <AuthorizeAppScreen {...base} /> };
export const AskMobile: Story = { globals: mobile, render: () => <AuthorizeAppScreen {...base} /> };
export const Failed: Story = {
  globals: { ...mobile, theme: 'dark' },
  render: () => <AuthorizeAppScreen {...base} error="Couldn’t allow access — try again" />,
};
export const Allowed: Story = { globals: mobile, render: () => <AuthorizeAppScreen {...base} doneHref="#" /> };
export const Invalid: Story = {
  globals: mobile,
  render: () => <AuthorizeAppScreen {...base} invalid="This app isn’t registered here. Try connecting it again." />,
};
