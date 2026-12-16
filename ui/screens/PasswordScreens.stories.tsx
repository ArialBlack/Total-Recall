import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ForgotPasswordScreen, ResetPasswordScreen } from './PasswordScreens';
import { desktop, mobile } from './story-helpers';

const meta: Meta = { title: 'Screens/Password' };
export default meta;
type Story = StoryObj;

export const Forgot: Story = { globals: desktop, render: () => <ForgotPasswordScreen /> };
export const ForgotMobile: Story = { globals: mobile, render: () => <ForgotPasswordScreen /> };
export const ForgotSent: Story = { globals: desktop, render: () => <ForgotPasswordScreen sentTo="alex@example.com" /> };
export const NewPassword: Story = { globals: desktop, render: () => <ResetPasswordScreen token="demo" /> };
export const NewPasswordError: Story = {
  globals: { ...desktop, theme: 'dark' },
  render: () => <ResetPasswordScreen token="demo" error="The two passwords differ" />,
};
export const LinkExpired: Story = { globals: desktop, render: () => <ResetPasswordScreen token="demo" invalid /> };
