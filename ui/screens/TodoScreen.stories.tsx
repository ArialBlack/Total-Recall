import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { TodoScreen } from './TodoScreen';
import { appData, desktop, mobile } from './story-helpers';
import { todoMemories } from '../mocks/data';

const meta: Meta<typeof TodoScreen> = {
  title: 'Screens/To-do',
  component: TodoScreen,
  args: { data: appData, items: todoMemories },
  parameters: {
    docs: {
      description: {
        component:
          'Every memory can become a to-do: a verb ("To watch" → "Watched", "To buy" → "Bought"), an optional deadline and who it’s for. ' +
          'The list groups by deadline; the calendar shows deadlines by day. Deadlines are relative to today, so the demo always has overdue / today / tomorrow.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof TodoScreen>;

export const List: Story = { globals: desktop };
export const ListDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const ListWithDone: Story = { globals: desktop, args: { initialShowDone: true } };
export const ToBuyForLena: Story = { globals: desktop, args: { initialVerb: 'buy', initialPerson: 'p-lena' } };
export const Calendar: Story = { globals: desktop, args: { initialView: 'calendar' } };
export const CalendarDark: Story = { globals: { ...desktop, theme: 'dark' }, args: { initialView: 'calendar' } };
export const Mobile: Story = { globals: mobile };
export const CalendarMobile: Story = { globals: mobile, args: { initialView: 'calendar' } };
export const Empty: Story = { globals: desktop, args: { items: [] } };
