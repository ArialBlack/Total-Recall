import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState, type ComponentProps, type ReactNode } from 'react';
import type { MemoryKind } from '../types';
import { CaptureDialog } from './CaptureDialog';
import { CommandPalette } from './CommandPalette';
import { CollectionPicker } from './CollectionPicker';
import { ChatPanel } from './ChatPanel';
import { ContactPicker } from './Contacts';
import { DuePicker } from './Calendar';
import { Button } from '../primitives/Button';
import { askAnswer, chatThread, collections, contacts, memories, photo } from '../mocks/data';

const meta: Meta = {
  title: 'Components/Dialogs',
  parameters: { layout: 'fullscreen' },
};
export default meta;
type Story = StoryObj;

const desktop = { viewport: { value: 'laptop', isRotated: false } };
const mobile = { viewport: { value: 'mobile', isRotated: false } };

/** Placeholder background so the overlay dimming is visible */
function Backdrop({ children, label, onOpen }: { children: ReactNode; label: string; onOpen: () => void }) {
  return (
    <div className="min-h-screen bg-canvas p-8">
      <Button onClick={onOpen}>{label}</Button>
      {children}
    </div>
  );
}

function Capture({
  kind,
  stage,
  todo,
}: {
  kind: MemoryKind;
  stage?: 'processing';
  todo?: ComponentProps<typeof CaptureDialog>['initialTodo'];
}) {
  const [open, setOpen] = useState(true);
  // Without a server the form shows a ready-made preview
  const demo: ComponentProps<typeof CaptureDialog>['demo'] =
    kind === 'link'
      ? {
          url: 'https://niklan.net/blog/drupal-11-3-overview',
          preview: {
            url: 'https://niklan.net/blog/drupal-11-3-overview',
            siteName: 'niklan.net',
            title: 'Drupal 11.3 overview: what’s new',
            description: 'Recipes are stable, lazy forms, and the new Icon API.',
            image: photo('code', 240, 160),
          },
        }
      : kind === 'product'
        ? {
            url: 'https://www.hay.com/lamps/pc-portable',
            preview: {
              url: 'https://www.hay.com/lamps/pc-portable',
              siteName: 'hay.com',
              title: 'PC Portable lamp, iron red',
              image: photo('lamp', 300, 300),
              product: { price: 89, currency: 'USD', store: 'HAY' },
            },
            price: '89',
            store: 'HAY',
          }
        : kind === 'image'
          ? { images: [photo('snow', 300, 300), photo('family2', 300, 300)] }
          : undefined;
  return (
    <Backdrop label="New memory" onOpen={() => setOpen(true)}>
      <CaptureDialog
        open={open}
        onClose={() => setOpen(false)}
        collections={collections}
        contacts={contacts}
        initialKind={kind}
        initialStage={stage}
        initialTodo={todo}
        demo={demo}
      />
    </Backdrop>
  );
}

export const NewNote: Story = { globals: desktop, render: () => <Capture kind="note" /> };
export const NewLink: Story = { globals: desktop, render: () => <Capture kind="link" /> };
export const NewLinkAsTodo: Story = {
  globals: desktop,
  render: () => <Capture kind="link" todo={{ verb: 'watch', forContactIds: ['p-sasha'] }} />,
};
export const NewProduct: Story = { globals: desktop, render: () => <Capture kind="product" /> };
export const NewProductMobile: Story = { globals: mobile, render: () => <Capture kind="product" /> };
export const NewPhoto: Story = { globals: desktop, render: () => <Capture kind="image" /> };

function Contacts_() {
  const [open, setOpen] = useState(true);
  return (
    <Backdrop label="Who is it for?" onOpen={() => setOpen(true)}>
      <ContactPicker open={open} onClose={() => setOpen(false)} contacts={contacts} initial={['p-lena']} />
    </Backdrop>
  );
}
export const ContactPicker_: Story = { globals: desktop, render: () => <Contacts_ /> };
export const ContactPickerMobile: Story = { globals: mobile, render: () => <Contacts_ /> };

/** Deadline picker: quick options + a month; click the chip */
export const DeadlinePicker: Story = {
  globals: desktop,
  render: function Render() {
    const [due, setDue] = useState<string | undefined>();
    return (
      <div className="min-h-screen bg-canvas p-8">
        <DuePicker value={due} onChange={setDue} defaultOpen />
      </div>
    );
  },
};
export const NewMemoryMobile: Story = { globals: mobile, render: () => <Capture kind="link" /> };
export const Processing: Story = { globals: desktop, render: () => <Capture kind="link" stage="processing" /> };
export const ProcessingDark: Story = { globals: { ...desktop, theme: 'dark' }, render: () => <Capture kind="link" stage="processing" /> };

function Palette({ query }: { query?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <Backdrop label="⌘K" onOpen={() => setOpen(true)}>
      <CommandPalette open={open} onClose={() => setOpen(false)} recent={memories} collections={collections} initialQuery={query} />
    </Backdrop>
  );
}

export const CommandPalette_: Story = { globals: desktop, render: () => <Palette /> };
export const CommandPaletteWithQuery: Story = { globals: desktop, render: () => <Palette query="jap" /> };
export const CommandPaletteDark: Story = { globals: { ...desktop, theme: 'dark' }, render: () => <Palette /> };

function Picker() {
  const [open, setOpen] = useState(true);
  return (
    <Backdrop label="Add to collection" onOpen={() => setOpen(true)}>
      <CollectionPicker open={open} onClose={() => setOpen(false)} collections={collections} initial={['c-travel']} count={3} />
    </Backdrop>
  );
}

export const CollectionPicker_: Story = { globals: desktop, render: () => <Picker /> };
export const CollectionPickerMobile: Story = { globals: mobile, render: () => <Picker /> };

export const MemoryChat: Story = {
  globals: desktop,
  render: () => (
    <div className="flex h-screen justify-end bg-canvas">
      <div className="w-[440px] border-l border-line">
        <ChatPanel
          title="Ask about this memory"
          context="Drupal 11.3 overview: what’s new"
          messages={[...chatThread, { id: 'p', role: 'assistant', content: '', pending: true }]}
          suggestions={['Summarize this', 'What’s the key point?', 'Find similar on the web']}
        />
      </div>
    </div>
  ),
};

export const AskYourMemory: Story = {
  globals: desktop,
  render: () => (
    <div className="flex h-screen justify-end bg-canvas">
      <div className="w-[440px] border-l border-line">
        <ChatPanel
          title="Ask your memory"
          context="Answers from all your memories"
          messages={[{ id: 'q', role: 'user', content: 'Where did I want to travel?' }, askAnswer]}
          suggestions={['What did I save about Drupal?', 'Recipes with apples']}
          canSave
        />
      </div>
    </div>
  ),
};

export const EmptyChat: Story = {
  globals: mobile,
  render: () => (
    <div className="h-screen">
      <ChatPanel title="Ask your memory" context="Across all memories" messages={[]} suggestions={['What did I read this week?', 'Gift ideas']} />
    </div>
  ),
};
