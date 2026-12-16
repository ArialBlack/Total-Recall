import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CollectionScreen } from './CollectionScreen';
import { appData, desktop, mobile } from './story-helpers';
import { collections, memories, olderMemories, photo } from '../mocks/data';
import type { Memory } from '../types';

const travel = collections.find((c) => c.id === 'c-travel')!;

/** Memories in the “Travel” collection: from mocks + a few extra ones */
const extra: Memory[] = [
  {
    id: 'tr1',
    kind: 'image',
    title: 'Lake Como at sunrise',
    excerpt: 'Mist over the water, boats at the pier in Bellagio.',
    image: photo('como', 1200, 800),
    imageAspect: 1.5,
    createdAt: '2026-09-14T06:30:00.000Z',
    tags: ['italy', 'lake'],
    collectionIds: ['c-travel'],
    status: 'ready',
    favorite: true,
  },
  {
    id: 'tr2',
    kind: 'note',
    title: 'Mountain packing list',
    excerpt: 'Thermal layers, trekking poles, headlamp, first-aid kit, power bank, spare socks.',
    createdAt: '2026-08-02T20:00:00.000Z',
    tags: ['packing', 'mountains'],
    collectionIds: ['c-travel'],
    status: 'ready',
  },
  {
    id: 'tr3',
    kind: 'link',
    title: 'Best viewpoints in Lisbon',
    excerpt: 'Santa Luzia, Graça, São Pedro de Alcântara — when to go and where to grab a coffee.',
    url: 'https://www.timeout.com/lisbon/miradouros',
    image: photo('miradouro', 1200, 700),
    imageAspect: 1.7,
    createdAt: '2026-05-20T10:00:00.000Z',
    tags: ['lisbon'],
    collectionIds: ['c-travel'],
    status: 'ready',
  },
  {
    id: 'tr4',
    kind: 'file',
    title: 'Flight tickets Moscow — Tokyo',
    fileName: 'boarding-pass-SU262.pdf',
    fileSize: '320 KB',
    excerpt: 'Flight SU262, April 14, seat 23A.',
    createdAt: '2026-02-11T09:00:00.000Z',
    tags: ['japan', 'tickets'],
    collectionIds: ['c-travel'],
    status: 'ready',
  },
  {
    id: 'tr5',
    kind: 'image',
    title: 'Kyoto streets at night',
    image: photo('gion', 900, 1200),
    imageAspect: 3 / 4,
    createdAt: '2026-04-18T19:00:00.000Z',
    tags: ['japan'],
    collectionIds: ['c-travel'],
    status: 'ready',
  },
];

const inTravel = [...memories, ...olderMemories].filter((m) => m.collectionIds.includes('c-travel'));
const travelMemories = [...inTravel, ...extra].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
const others = memories.filter((m) => !m.collectionIds.includes('c-travel'));

const meta: Meta<typeof CollectionScreen> = {
  title: 'Screens/Collection',
  component: CollectionScreen,
  args: { data: appData, collection: travel, memories: travelMemories, otherMemories: others },
};
export default meta;
type Story = StoryObj<typeof CollectionScreen>;

export const Desktop: Story = { globals: desktop };
export const DesktopDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
export const List: Story = { globals: desktop, args: { initialView: 'list' } };
export const ChatOpen: Story = { globals: desktop, args: { initialChatOpen: true } };
export const SelectMode: Story = { globals: desktop, args: { initialSelecting: true } };
const col = (id: string) => collections.find((c) => c.id === id)!;
const inCol = (id: string) => memories.filter((m) => m.collectionIds.includes(id));

/** A collection of only photos opens as a Pinterest-style wall */
export const PhotoCollection: Story = {
  globals: desktop,
  args: { collection: col('c-photos'), memories: [...inCol('c-photos'), memories[0], memories[9], memories[4]] },
};
export const PhotoCollectionMobile: Story = {
  globals: mobile,
  args: { collection: col('c-photos'), memories: [...inCol('c-photos'), memories[0], memories[9], memories[4]] },
};
/** A collection of products opens as a shopping list */
export const Wishlist: Story = { globals: desktop, args: { collection: col('c-wishlist'), memories: inCol('c-wishlist') } };
/** Movies with "To watch" / "Watched" */
export const Watchlist: Story = { globals: desktop, args: { collection: col('c-watch'), memories: inCol('c-watch') } };
export const EmptyCollection: Story = {
  globals: desktop,
  args: {
    collection: { id: 'c-new', name: 'Renovation ideas', emoji: '🏡', count: 0, covers: [], updatedAt: '2026-12-10T10:00:00.000Z' },
    memories: [],
  },
};
