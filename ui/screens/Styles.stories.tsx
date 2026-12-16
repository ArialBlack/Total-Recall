import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CollectionsScreen } from './CollectionsScreen';
import { appData, desktop, mobile } from './story-helpers';
import { collections } from '../mocks/data';

/**
 * The same Collections screen in alternative visual styles.
 * Styles are skins: token overrides + a thin structural layer in ui/styles/styles.css.
 * Any other story can be viewed in any style via the "Style" toolbar menu.
 */
const meta: Meta<typeof CollectionsScreen> = {
  title: 'Styles/Collections',
  component: CollectionsScreen,
  args: { data: appData, collections },
};
export default meta;
type Story = StoryObj<typeof CollectionsScreen>;

export const Modern: Story = { globals: { ...desktop, style: 'default' } };

export const Gradient: Story = { globals: { ...desktop, style: 'gradient' } };
export const GradientDark: Story = { globals: { ...desktop, style: 'gradient', theme: 'dark' } };
export const GradientMobile: Story = { globals: { ...mobile, style: 'gradient' } };

export const GlassAir: Story = { globals: { ...desktop, style: 'glass-air' } };
export const GlassAirDark: Story = { globals: { ...desktop, style: 'glass-air', theme: 'dark' } };
export const GlassAirMobile: Story = { globals: { ...mobile, style: 'glass-air' } };
