import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState, type ReactNode } from 'react';
import { Plus, Search, Sparkles, Trash2, Star, LayoutGrid, List, Rows3, Inbox, Heart } from 'lucide-react';
import { Button, IconButton } from './Button';
import { Input, Label, Switch, Textarea } from './Field';
import { Avatar, Badge, Chip, EmptyState, Kbd, Segmented, Skeleton, Tag } from './Display';
import { Toast } from './Overlay';
import { KindIcon, kindMeta } from '../memory/kind';
import type { MemoryKind } from '../types';

const meta: Meta = { title: 'Foundations/Design system', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const colors: { group: string; items: [string, string][] }[] = [
  {
    group: 'Surfaces',
    items: [
      ['canvas', 'bg-canvas'],
      ['surface', 'bg-surface'],
      ['surface-2', 'bg-surface-2'],
      ['surface-3', 'bg-surface-3'],
      ['line', 'bg-line'],
      ['line-strong', 'bg-line-strong'],
    ],
  },
  {
    group: 'Text',
    items: [
      ['ink', 'bg-ink'],
      ['ink-2', 'bg-ink-2'],
      ['ink-3', 'bg-ink-3'],
    ],
  },
  {
    group: 'Accent & status',
    items: [
      ['accent', 'bg-accent'],
      ['accent-strong', 'bg-accent-strong'],
      ['accent-soft', 'bg-accent-soft'],
      ['success', 'bg-success'],
      ['danger', 'bg-danger'],
    ],
  },
  {
    group: 'Memory kinds',
    items: [
      ['kind-link', 'bg-kind-link'],
      ['kind-note', 'bg-kind-note'],
      ['kind-image', 'bg-kind-image'],
      ['kind-file', 'bg-kind-file'],
    ],
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-12">
      <h2 className="mb-4 border-b border-line pb-2 font-display text-2xl font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export const Colors: Story = {
  render: () => (
    <div className="max-w-4xl">
      <p className="mb-8 max-w-2xl text-sm leading-6 text-ink-2">
        All colors are CSS variables in <code>ui/styles/ui.css</code>. The dark theme overrides the same tokens under the{' '}
        <code>.dark</code> class, so components don’t know about the theme. Switch the theme in the Storybook toolbar to compare.
      </p>
      {colors.map((g) => (
        <Section key={g.group} title={g.group}>
          <div className="grid grid-cols-3 gap-4 sm:grid-cols-6">
            {g.items.map(([name, cls]) => (
              <div key={name}>
                <div className={`h-16 rounded-2xl border border-line ${cls}`} />
                <div className="mt-1.5 text-xs font-medium text-ink">{name}</div>
              </div>
            ))}
          </div>
        </Section>
      ))}
    </div>
  ),
};

export const Typography: Story = {
  render: () => (
    <div className="max-w-3xl space-y-6">
      <div>
        <div className="mb-1 text-xs text-ink-3">Display · Literata 34/600</div>
        <div className="font-display text-[34px] font-semibold tracking-tight text-ink">Good evening, Alex</div>
      </div>
      <div>
        <div className="mb-1 text-xs text-ink-3">Memory title · Literata 24/600</div>
        <div className="font-display text-2xl font-semibold text-ink">Sunset on the Lisbon waterfront</div>
      </div>
      <div>
        <div className="mb-1 text-xs text-ink-3">Card title · Inter 15/600</div>
        <div className="text-[15px] font-semibold text-ink">How vector search works, in plain words</div>
      </div>
      <div>
        <div className="mb-1 text-xs text-ink-3">Body · Inter 15/28</div>
        <p className="prose-memory">
          Embeddings turn text into points in a high-dimensional space. Phrases with similar meaning end up close together — so the
          query “where we had ramen” finds a photo of an Ichiran receipt even if the word “ramen” isn’t on it.
        </p>
      </div>
      <div>
        <div className="mb-1 text-xs text-ink-3">Caption · Inter 13 / Eyebrow · 13 uppercase</div>
        <p className="text-[13px] text-ink-3">Today, 4:12 PM · from Telegram</p>
        <p className="mt-2 text-[13px] font-semibold uppercase tracking-wider text-ink-3">Recent searches</p>
      </div>
    </div>
  ),
};

export const Components: Story = {
  render: function Render() {
    const [sw, setSw] = useState(true);
    const [seg, setSeg] = useState('grid');
    return (
      <div className="max-w-4xl">
        <Section title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button icon={<Plus className="size-4" />}>New memory</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger" icon={<Trash2 className="size-4" />}>
              Delete
            </Button>
            <Button loading>Saving</Button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
            <IconButton label="Search">
              <Search />
            </IconButton>
            <IconButton label="Favorite" variant="outline">
              <Star />
            </IconButton>
            <IconButton label="AI" variant="accent">
              <Sparkles />
            </IconButton>
            <IconButton label="Active" active>
              <Heart />
            </IconButton>
          </div>
        </Section>
        <Section title="Fields">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Default</Label>
              <Input placeholder="Collection name" />
            </div>
            <div>
              <Label hint="with icon">Search</Label>
              <Input icon={<Search />} placeholder="Search your memory…" />
            </div>
            <div className="sm:col-span-2">
              <Label hint="optional">Why does it matter?</Label>
              <Textarea placeholder="Context helps you find it later" />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-6">
            <Switch checked={sw} onChange={setSw} label="Toggle" />
            <Segmented
              value={seg}
              onChange={setSeg}
              options={[
                { value: 'grid', icon: <LayoutGrid />, label: 'Grid' },
                { value: 'list', icon: <List />, label: 'List' },
                { value: 'timeline', icon: <Rows3 />, label: 'Timeline' },
              ]}
            />
          </div>
        </Section>
        <Section title="Tags, filters, badges">
          <div className="flex flex-wrap items-center gap-2">
            <Tag>travel</Tag>
            <Tag onRemove={() => {}}>japan</Tag>
            <Tag variant="suggested" onClick={() => {}}>
              portugal
            </Tag>
            <Tag variant="active">drupal</Tag>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Chip selected count={107}>
              All
            </Chip>
            {(Object.keys(kindMeta) as MemoryKind[]).map((k) => {
              const I = kindMeta[k].icon;
              return (
                <Chip key={k} icon={<I />} count={12}>
                  {kindMeta[k].plural}
                </Chip>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Badge>Soon</Badge>
            <Badge tone="accent">Custom</Badge>
            <Badge tone="success">Ready</Badge>
            <Badge tone="danger">Error</Badge>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
            <Avatar name="Alex Morgan" />
            {(Object.keys(kindMeta) as MemoryKind[]).map((k) => (
              <KindIcon key={k} kind={k} />
            ))}
          </div>
        </Section>
        <Section title="States">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-line bg-surface p-4">
              <Skeleton className="h-32" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <div className="flex flex-col justify-end gap-3">
              <Toast icon={<Sparkles />} action={<button className="font-semibold text-accent">Open</button>}>
                Memory saved — AI is processing it
              </Toast>
            </div>
          </div>
          <div className="mt-4 rounded-3xl border border-line bg-surface">
            <EmptyState
              icon={<Inbox />}
              title="Your memories will live here"
              description="Save your first link, photo, or thought."
              action={<Button icon={<Plus className="size-4" />}>First memory</Button>}
            />
          </div>
        </Section>
      </div>
    );
  },
};
