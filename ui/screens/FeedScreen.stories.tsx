import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FeedScreen } from './FeedScreen';
import { appData, desktop, mobile } from './story-helpers';
import { memories, stats } from '../mocks/data';

const meta: Meta<typeof FeedScreen> = {
  title: 'Screens/Feed',
  component: FeedScreen,
  args: { data: appData, memories, stats },
};
export default meta;
type Story = StoryObj<typeof FeedScreen>;

export const Desktop: Story = { globals: desktop };
export const DesktopDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
export const List: Story = { globals: desktop, args: { initialView: 'list' } };
export const Timeline: Story = { globals: desktop, args: { initialView: 'timeline' } };
export const SelectMode: Story = { globals: desktop, args: { initialSelecting: true } };
export const Loading: Story = { globals: desktop, args: { loading: true } };
export const FirstRun: Story = { globals: desktop, args: { memories: [] } };
export const FirstRunMobile: Story = { globals: mobile, args: { memories: [] } };
/** Type filters switch the layout: photos — a Pinterest wall or a gallery by month */
export const Photos: Story = { globals: desktop, args: { initialKind: 'image' } };
export const PhotosByMonth: Story = { globals: desktop, args: { initialKind: 'image', initialView: 'months' } };
export const PhotosMobile: Story = { globals: mobile, args: { initialKind: 'image' } };
export const PhotosDark: Story = { globals: { ...desktop, theme: 'dark' }, args: { initialKind: 'image' } };
/** Shopping — a list with a total and a recipient filter */
export const Shopping: Story = { globals: desktop, args: { initialKind: 'product' } };
export const ShoppingMobile: Story = { globals: mobile, args: { initialKind: 'product' } };
export const AiAnswers: Story = { globals: desktop, args: { initialKind: 'answer' } };
export const Favorites: Story = {
  globals: desktop,
  args: { title: 'Favorites', active: 'favorites', memories: memories.filter((m) => m.favorite) },
};
