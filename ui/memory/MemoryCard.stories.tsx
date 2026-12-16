import type React from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { MemoryCard, MemoryCardSkeleton, MemoryRow } from './MemoryCard';
import { ImageCollage, Lightbox, memoryImages } from './Gallery';
import { collections, contacts, memories, searchResults } from '../mocks/data';

const meta: Meta<typeof MemoryCard> = {
  title: 'Components/Memory card',
  component: MemoryCard,
  parameters: { layout: 'padded' },
  args: { collections, contacts },
};
const byId = (id: string) => memories.find((m) => m.id === id)!;

const narrow = [
  (Story: React.ComponentType) => (
    <div className="max-w-[300px]">
      <Story />
    </div>
  ),
];
export default meta;
type Story = StoryObj<typeof MemoryCard>;

export const Photo: Story = { args: { memory: memories[0] }, decorators: narrow };
export const Link: Story = { args: { memory: memories[1] }, decorators: narrow };
export const Note: Story = { args: { memory: memories[2] }, decorators: narrow };
export const File: Story = { args: { memory: memories[5] }, decorators: narrow };
export const Processing: Story = { args: { memory: memories[8] }, decorators: narrow };
export const Failed: Story = { args: { memory: memories[11] }, decorators: narrow };
export const SelectedInSelectMode: Story = { args: { memory: memories[1], selectable: true, selected: true }, decorators: narrow };
export const SearchResult: Story = { args: { memory: searchResults[0], showScore: true }, decorators: narrow };

export const MultiPhoto: Story = { args: { memory: byId('m13') }, decorators: narrow };
export const ThreePhotos: Story = { args: { memory: byId('m14') }, decorators: narrow };
export const TodoWithDeadline: Story = { args: { memory: byId('m16') }, decorators: narrow };
export const TodoDone: Story = { args: { memory: byId('m17') }, decorators: narrow };
export const Product: Story = { args: { memory: byId('m20') }, decorators: narrow };
export const AiAnswer: Story = { args: { memory: byId('m21') }, decorators: narrow };
export const ForSomeone: Story = { args: { memory: memories[2] }, decorators: narrow };

/** Collage layouts for 2, 3, 4 and 6 photos */
export const Collages: Story = {
  render: () => {
    const imgs = memoryImages(byId('m13'));
    return (
      <div className="grid max-w-4xl grid-cols-2 gap-4 md:grid-cols-4">
        {[2, 3, 4, 6].map((n) => (
          <div key={n} className="overflow-hidden rounded-2xl border border-line">
            <ImageCollage images={imgs.slice(0, n)} />
            <div className="p-2 text-xs text-ink-3">{n} photos</div>
          </div>
        ))}
      </div>
    );
  },
};

/** Full-screen viewer: ← → keys, thumbnails, captions */
export const PhotoViewer: Story = {
  parameters: { layout: 'fullscreen' },
  render: function Render() {
    const [open, setOpen] = useState(true);
    return (
      <div className="p-8">
        <button className="text-sm text-accent underline" onClick={() => setOpen(true)}>
          Open viewer
        </button>
        {open && <Lightbox images={memoryImages(byId('m13'))} index={1} title="Weekend in Porto" onClose={() => setOpen(false)} />}
      </div>
    );
  },
};

export const NewKinds: Story = {
  render: () => (
    <div className="grid max-w-5xl grid-cols-2 items-start gap-4 md:grid-cols-4">
      {['m13', 'm16', 'm20', 'm21', 'm14', 'm22', 'm25', 'm17'].map((id) => (
        <MemoryCard key={id} memory={byId(id)} collections={collections} contacts={contacts} />
      ))}
    </div>
  ),
};

export const AllKinds: Story = {
  render: () => (
    <div className="grid max-w-5xl grid-cols-2 gap-4 md:grid-cols-4">
      {[memories[0], memories[1], memories[2], memories[5], memories[8], memories[11]].map((m) => (
        <MemoryCard key={m.id} memory={m} collections={collections} />
      ))}
      <MemoryCardSkeleton />
      <MemoryCardSkeleton tall />
    </div>
  ),
};

export const ListRows: Story = {
  render: function Render() {
    const [sel, setSel] = useState<string[]>(['m2']);
    return (
      <div className="max-w-2xl space-y-0.5">
        {memories.slice(0, 7).map((m) => (
          <MemoryRow
            key={m.id}
            memory={m}
            selectable
            selected={sel.includes(m.id)}
            onSelect={(x) => setSel((s) => (s.includes(x.id) ? s.filter((i) => i !== x.id) : [...s, x.id]))}
          />
        ))}
      </div>
    );
  },
};
