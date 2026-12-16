import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LoginScreen } from './LoginScreen';
import { desktop, mobile } from './story-helpers';

const meta: Meta<typeof LoginScreen> = {
  title: 'Screens/Sign in',
  component: LoginScreen,
};
export default meta;
type Story = StoryObj<typeof LoginScreen>;

export const Desktop: Story = { globals: desktop };
export const DesktopDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
export const LoginError: Story = { globals: desktop, args: { error: 'Wrong email or password', defaultEmail: 'alex@example.com' } };
export const EmailOnly: Story = { globals: desktop, args: { googleEnabled: false } };
export const SigningIn: Story = { globals: desktop, args: { loading: true } };
export const RegistrationOpen: Story = { globals: desktop, args: { registrationEnabled: true } };
export const WithForgotPassword: Story = { globals: desktop, args: { forgotPasswordHref: '#' } };
export const AfterPasswordReset: Story = {
  globals: desktop,
  args: { forgotPasswordHref: '#', notice: 'Your password is changed. Sign in with the new one.' },
};
