import { defineManifest } from '@crxjs/vite-plugin';

const manifest = defineManifest({
  manifest_version: 3,
  name: 'Total Recall Clipper',
  version: '0.3.0',
  description: 'Save pages, articles, quotes, pictures and X threads to Total Recall.',
  icons: {
    128: 'icons/icon-128.png',
  },
  action: {
    default_title: 'Save to Total Recall',
    default_popup: 'src/popup/index.html',
    default_icon: {
      128: 'icons/icon-128.png',
    },
  },
  options_page: 'src/options/index.html',
  background: {
    service_worker: 'src/background.ts',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['http://*/*', 'https://*/*'],
      js: ['src/content/toast.ts', 'src/content/article-selector.ts'],
      run_at: 'document_idle',
    },
  ],
  permissions: ['activeTab', 'storage', 'contextMenus', 'tabs', 'notifications', 'scripting'],
  // Any server (self-hosted anywhere), pictures from any site, X threads
  host_permissions: ['<all_urls>'],
});

export default manifest;
