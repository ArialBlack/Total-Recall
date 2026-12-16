import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MemoryScreen } from './MemoryScreen';
import { appData, desktop, mobile } from './story-helpers';
import { chatThread, memories, olderMemories } from '../mocks/data';

const related = [memories[3], memories[6], memories[10], olderMemories[2]];
const photoRelated = [memories[9], olderMemories[0], memories[6], memories[4]];
const byId = (id: string) => memories.find((m) => m.id === id)!;
const shopRelated = ['m22', 'm23', 'm3', 'm24'].map(byId);

const meta: Meta<typeof MemoryScreen> = {
  title: 'Screens/Memory',
  component: MemoryScreen,
  args: { data: appData, memory: memories[1], related, chat: chatThread },
};
export default meta;
type Story = StoryObj<typeof MemoryScreen>;

export const Link: Story = { globals: desktop };
export const LinkDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Photo: Story = { globals: desktop, args: { memory: memories[0], related: photoRelated } };
export const Note: Story = { globals: desktop, args: { memory: memories[2] } };
export const File: Story = { globals: desktop, args: { memory: memories[5] } };
export const Processing: Story = { globals: desktop, args: { memory: memories[8], related: [] } };
export const EditingText: Story = { globals: desktop, args: { initialEditing: true } };
export const ChatOpen: Story = { globals: desktop, args: { initialChatOpen: true } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
export const MobilePhoto: Story = { globals: mobile, args: { memory: memories[0], related: photoRelated } };

/** Several photos: bento gallery, click → full-screen viewer */
export const MultiPhoto: Story = { globals: desktop, args: { memory: byId('m13'), related: photoRelated } };
export const MultiPhotoMobile: Story = { globals: mobile, args: { memory: byId('m13'), related: photoRelated } };
export const ThreePhotos: Story = { globals: desktop, args: { memory: byId('m14'), related: photoRelated } };

/** To-do with a verb, a deadline and a recipient */
export const MovieToWatch: Story = { globals: desktop, args: { memory: byId('m16'), related: [byId('m17'), byId('m18'), byId('m19')] } };
export const MovieWatched: Story = { globals: desktop, args: { memory: byId('m17'), related: [byId('m16')] } };
export const NoTodoYet: Story = { globals: desktop, args: { memory: byId('m27'), related: [byId('m28'), byId('m21')] } };

/** Shopping: price, store, "Bought" checkbox, who it's for */
export const Product: Story = { globals: desktop, args: { memory: byId('m20'), related: shopRelated } };
export const ProductMobile: Story = { globals: mobile, args: { memory: byId('m20'), related: shopRelated } };
export const ProductDark: Story = { globals: { ...desktop, theme: 'dark' }, args: { memory: byId('m20'), related: shopRelated } };

/** Saved AI answer: from your memory + beyond your memory (AI knowledge, web) */
export const AiAnswer: Story = { globals: desktop, args: { memory: byId('m21'), related: [byId('m27'), byId('m28')] } };
export const AiAnswerMobile: Story = { globals: mobile, args: { memory: byId('m21'), related: [byId('m27'), byId('m28')] } };
export const AiAnswerDark: Story = { globals: { ...desktop, theme: 'dark' }, args: { memory: byId('m21'), related: [byId('m27'), byId('m28')] } };
