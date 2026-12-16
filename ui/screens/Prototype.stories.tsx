import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect, useState } from 'react';
import type { NavKey } from '../layout/AppShell';
import { FeedScreen } from './FeedScreen';
import { SearchScreen } from './SearchScreen';
import { MemoryScreen } from './MemoryScreen';
import { CollectionsScreen } from './CollectionsScreen';
import { CollectionScreen } from './CollectionScreen';
import { SettingsScreen } from './SettingsScreen';
import { TagsScreen } from './TagsScreen';
import { LoginScreen } from './LoginScreen';
import { appData, desktop, mobile } from './story-helpers';
import { TodoScreen } from './TodoScreen';
import {
  askAnswer,
  beyondAnswer,
  todoMemories,
  chatThread,
  collections,
  memories,
  olderMemories,
  recentSearches,
  searchResults,
  stats,
  tags,
} from '../mocks/data';

type Route = { key: NavKey | 'login'; id?: string };

const allMemories = [...memories, ...olderMemories];

/**
 * Clickable prototype: every screen is wired up with navigation.
 * Cards open a memory, “back” returns, ⌘K works everywhere.
 */
function App({ start = { key: 'home' } as Route }) {
  const [stack, setStack] = useState<Route[]>([start]);
  const route = stack[stack.length - 1];

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  const go = (key: NavKey, id?: string) => setStack((s) => [...s, { key, id }]);
  const back = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : [{ key: 'home' }]));
  const nav = { onNavigate: go, onOpenMemory: (id: string) => go('memory', id) };
  const k = `${route.key}-${route.id ?? ''}-${stack.length}`;

  switch (route.key) {
    case 'login':
      return (
        <div onClick={() => setStack([{ key: 'home' }])}>
          <LoginScreen />
        </div>
      );
    case 'search':
      return (
        <SearchScreen
          key={k}
          data={appData}
          recentSearches={recentSearches}
          tags={tags}
          query="where did I want to travel"
          results={searchResults}
          answer={askAnswer}
          beyond={beyondAnswer}
          savedAnswerId="m21"
          {...nav}
        />
      );
    case 'todo':
      return <TodoScreen key={k} data={appData} items={todoMemories} {...nav} />;
    case 'memory': {
      const memory = allMemories.find((m) => m.id === route.id) ?? memories[1];
      const related = memories.filter((m) => m.id !== memory.id && m.kind !== 'file').slice(0, 4);
      return (
        <MemoryScreen key={k} data={appData} memory={memory} related={related} chat={chatThread} onBack={back} {...nav} />
      );
    }
    case 'collections':
      return <CollectionsScreen key={k} data={appData} collections={collections} {...nav} />;
    case 'collection': {
      const collection = collections.find((c) => c.id === route.id) ?? collections[0];
      const inside = memories.filter((m) => m.collectionIds.includes(collection.id));
      return (
        <CollectionScreen
          key={k}
          data={appData}
          collection={collection}
          memories={inside}
          otherMemories={memories.filter((m) => !inside.includes(m))}
          onBack={back}
          {...nav}
        />
      );
    }
    case 'favorites':
      return (
        <FeedScreen
          key={k}
          data={appData}
          memories={memories.filter((m) => m.favorite)}
          title="Favorites"
          active="favorites"
          {...nav}
        />
      );
    case 'tags':
      return <TagsScreen key={k} data={appData} tags={tags} memories={memories} {...nav} />;
    case 'settings':
      return <SettingsScreen key={k} data={appData} {...nav} />;
    default:
      return <FeedScreen key={k} data={appData} memories={memories} stats={stats} {...nav} />;
  }
}

const meta: Meta<typeof App> = {
  title: 'Prototype/Full app',
  component: App,
  parameters: {
    docs: {
      description: {
        component:
          'All screens wired together. Open a card or a collection, press ⌘K or “Ask your memory”. Switch the theme in the Storybook toolbar or the profile menu.',
      },
    },
  },
};
export default meta;
type Story = StoryObj<typeof App>;

export const Desktop: Story = { globals: desktop };
export const DesktopDark: Story = { globals: { ...desktop, theme: 'dark' } };
export const Mobile: Story = { globals: mobile };
export const MobileDark: Story = { globals: { ...mobile, theme: 'dark' } };
export const FromSignIn: Story = { globals: desktop, args: { start: { key: 'login' } } };
