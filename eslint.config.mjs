import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

/** `npm run lint`: the app, the extension, the bot, scripts and tests */
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The UI kit also runs in Storybook without Next. Its images are user assets (previews the server
    // already resized, blob: URLs of picked files, pages' og:images), which next/image can't optimise
    files: ['ui/**'],
    rules: { '@next/next/no-img-element': 'off' },
  },
  globalIgnores([
    // Builds and generated files
    '.next/**',
    '.next-*/**',
    'out/**',
    'storybook-static/**',
    'next-env.d.ts',
    'chrome-extension/dist/**',
    'telegram-bot/dist/**',
    'android/**/build/**',
    // Test output, data and uploads
    'playwright-report/**',
    'test-results/**',
    'e2e/.auth/**',
    'data/**',
    'uploads/**',
    '.e2e-uploads/**',
  ]),
]);
