import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SearchScreen } from './SearchScreen';
import { appData, desktop, mobile } from './story-helpers';
import { askAnswer, beyondAnswer, recentSearches, searchResults, tags } from '../mocks/data';

const meta: Meta<typeof SearchScreen> = {
  title: 'Screens/Search',
  component: SearchScreen,
  args: { data: appData, recentSearches, tags },
};
export default meta;
type Story = StoryObj<typeof SearchScreen>;

const withResults = { query: 'where did I want to travel', results: searchResults, answer: askAnswer };

export const Results: Story = { globals: desktop, args: withResults };
export const ResultsDark: Story = { globals: { ...desktop, theme: 'dark' }, args: withResults };
export const ResultsMobile: Story = { globals: mobile, args: withResults };
export const ResultsMobileDark: Story = { globals: { ...mobile, theme: 'dark' }, args: withResults };
/** Future: AI adds what it knows beyond your memories; the answer can be saved as a memory */
export const ResultsBeyondMemory: Story = { globals: desktop, args: { ...withResults, beyond: beyondAnswer, savedAnswerId: 'm21' } };
export const ResultsBeyondMemoryMobile: Story = { globals: mobile, args: { ...withResults, beyond: beyondAnswer, savedAnswerId: 'm21' } };
export const EmptyQuery: Story = { globals: desktop };
export const EmptyQueryMobile: Story = { globals: mobile };
export const Loading: Story = { globals: desktop, args: { query: 'where did I want to travel', loading: true, results: searchResults } };
export const NoResults: Story = { globals: desktop, args: { query: 'photos of a cat on Mars', results: [] } };
