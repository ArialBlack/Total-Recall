import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ConnectDeviceScreen, type ConnectDeviceScreenProps } from './ConnectDeviceScreen';
import { desktop, mobile } from './story-helpers';

const meta: Meta = { title: 'Screens/Connect device' };
export default meta;
type Story = StoryObj;

const base: ConnectDeviceScreenProps = { appName: 'Total Recall for Android', device: 'Pixel 8', account: 'alex@example.com', cancelHref: '#' };

export const Ask: Story = { globals: desktop, render: () => <ConnectDeviceScreen {...base} /> };
export const AskMobile: Story = { globals: mobile, render: () => <ConnectDeviceScreen {...base} /> };
export const Failed: Story = {
  globals: { ...mobile, theme: 'dark' },
  render: () => <ConnectDeviceScreen {...base} error="Couldn’t connect — try again" />,
};
export const Connected: Story = { globals: mobile, render: () => <ConnectDeviceScreen {...base} doneHref="#" /> };
export const Invalid: Story = { globals: mobile, render: () => <ConnectDeviceScreen {...base} invalid /> };
