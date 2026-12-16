import type { Decorator, Preview } from '@storybook/nextjs-vite';
import { withThemeByClassName } from '@storybook/addon-themes';
import '@fontsource-variable/inter';
import '@fontsource-variable/literata';
// Fonts for the alternative styles
import '@fontsource-variable/plus-jakarta-sans';
import '../ui/styles/ui.css';
import '../ui/styles/styles.css';

/** Style → classes on <html>. A variant can stack on a base style. */
const STYLES: Record<string, string[]> = {
  gradient: ['style-gradient'],
  // style-glass is only a base layer for Glass Air, not a style of its own
  'glass-air': ['style-glass', 'style-glass-air'],
};
const ALL_CLASSES = [...new Set(Object.values(STYLES).flat())];

/** Applies the "Style" toolbar choice as classes on <html> */
const withStyle: Decorator = (Story, context) => {
  const active = STYLES[context.globals.style as string] ?? [];
  const root = document.documentElement;
  ALL_CLASSES.forEach((c) => root.classList.toggle(c, active.includes(c)));
  return <Story />;
};

const preview: Preview = {
  globalTypes: {
    style: {
      description: 'Visual style',
      toolbar: {
        title: 'Style',
        icon: 'paintbrush',
        dynamicTitle: true,
        items: [
          { value: 'default', title: 'Modern (default)' },
          { value: 'gradient', title: 'Gradient' },
          { value: 'glass-air', title: 'Glass Air' },
        ],
      },
    },
  },
  initialGlobals: { style: 'glass-air' },
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true },
    controls: { expanded: true },
    backgrounds: { disable: true },
    viewport: {
      options: {
        mobile: { name: 'Mobile · 390', styles: { width: '390px', height: '844px' }, type: 'mobile' },
        tablet: { name: 'Tablet · 820', styles: { width: '820px', height: '1180px' }, type: 'tablet' },
        laptop: { name: 'Laptop · 1280', styles: { width: '1280px', height: '800px' }, type: 'desktop' },
        desktop: { name: 'Desktop · 1440', styles: { width: '1440px', height: '900px' }, type: 'desktop' },
      },
    },
    options: {
      storySort: {
        order: [
          'Introduction',
          'Prototype',
          'Styles',
          'Screens',
          ['Sign in', 'Feed', 'Search', 'To-do', 'Memory', 'Collections', 'Collection', 'Tags', 'Settings'],
          'Components',
          'Foundations',
        ],
      },
    },
  },
  decorators: [
    withStyle,
    withThemeByClassName({
      themes: { light: '', dark: 'dark' },
      defaultTheme: 'light',
      parentSelector: 'html',
    }),
  ],
};

export default preview;
