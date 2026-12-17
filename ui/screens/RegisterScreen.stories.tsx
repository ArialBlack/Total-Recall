import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { RegisterScreen } from './RegisterScreen';
import { desktop, mobile } from './story-helpers';

const meta: Meta<typeof RegisterScreen> = {
  title: 'Screens/Sign up',
  component: RegisterScreen,
};
export default meta;
type Story = StoryObj<typeof RegisterScreen>;

export const Desktop: Story = { globals: desktop };
export const DesktopDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Mobile: Story = { globals: mobile };
export const EmailOnly: Story = { globals: desktop, args: { googleEnabled: false } };
export const EmailTaken: Story = {
  globals: desktop,
  args: {
    error: 'There is already an account with this email — sign in instead',
    defaultName: 'Alex Morgan',
    defaultEmail: 'alex@example.com',
  },
};
export const Creating: Story = { globals: desktop, args: { loading: true } };
