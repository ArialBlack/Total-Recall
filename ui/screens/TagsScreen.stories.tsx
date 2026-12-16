import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { TagsScreen } from './TagsScreen';
import { appData, desktop, mobile } from './story-helpers';
import { memories, tags } from '../mocks/data';

const suggested = {
  items: [
    { memoryId: 'm-1', tag: 'portugal', memoryTitle: 'Sunset on the Lisbon waterfront' },
    { memoryId: 'm-2', tag: 'cms', memoryTitle: "What's new in Drupal 11.3" },
    { memoryId: 'm-3', tag: 'apples', memoryTitle: "Grandma's apple pie recipe" },
  ],
  total: 3,
};

const meta: Meta<typeof TagsScreen> = {
  title: 'Screens/Tags',
  component: TagsScreen,
  args: { data: appData, tags, memories, suggested },
};
export default meta;
type Story = StoryObj<typeof TagsScreen>;

export const Cloud: Story = { globals: desktop, args: { initialTag: 'travel' } };
export const CloudDark: Story = { globals: { ...desktop, theme: 'dark' }, args: { initialTag: 'travel' } };
export const List: Story = { globals: desktop, args: { initialView: 'list', initialTag: 'drupal' } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
