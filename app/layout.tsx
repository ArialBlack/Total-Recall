import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/literata';
import '@/ui/styles/ui.css';
import '@/ui/styles/styles.css';

export const metadata: Metadata = {
  title: 'Total Recall',
  description: 'Your personal memory: links, notes, photos and files — found by meaning.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f4fb' },
    { media: '(prefers-color-scheme: dark)', color: '#0e0c1d' },
  ],
};

// Applies the saved theme before the first paint (no light flash in dark mode).
// Key and values match ui/layout/AppShell.tsx (THEME_KEY, ThemeChoice).
const themeScript = `(() => {
  try {
    const t = localStorage.getItem('tr-theme') || 'system';
    const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch {}
})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The visual style is fixed: Glass Air (stacked on the glass base layer)
    <html lang="en" className="style-glass style-glass-air" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">
        <div id="app-root">{children}</div>
      </body>
    </html>
  );
}
