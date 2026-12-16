import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CollectionsScreen } from './CollectionsScreen';
import { appData, desktop, mobile } from './story-helpers';
import { collections } from '../mocks/data';
import type { SmartCollection } from '../types';

const smart: SmartCollection[] = [
  { id: 'unsorted', title: 'Unsorted', count: 14 },
  { id: 'unread', title: 'Unread links', count: 6 },
  { id: 'photos', title: 'Photos this year', count: 38 },
  { id: 'documents', title: 'Documents', count: 6 },
];

const meta: Meta<typeof CollectionsScreen> = {
  title: 'Screens/Collections',
  component: CollectionsScreen,
  args: { data: appData, collections, smart },
};
export default meta;
type Story = StoryObj<typeof CollectionsScreen>;

export const Desktop: Story = { globals: desktop };
export const DesktopDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
export const Empty: Story = { globals: desktop, args: { collections: [] } };
export const CreatingCollection: Story = { globals: desktop, args: { initialCreateOpen: true } };
