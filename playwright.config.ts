import { defineConfig, devices } from '@playwright/test';
import {
  E2E_BASE_URL,
  E2E_BOT_SECRET,
  E2E_BOT_USERNAME,
  E2E_CLOSED_PORT,
  E2E_CLOSED_URL,
  E2E_DATABASE_URL,
  E2E_PORT,
  E2E_SMTP_URL,
  STORAGE_STATE,
} from './e2e/env';

/**
 * E2E: own server (:3002, its own build dir) on its own database
 * (total_recall_test, wiped and seeded in global-setup). Needs Postgres with pgvector from docker compose.
 * E2E_DOCKER=1: the server, the database and the fixture site are containers of the production image
 * (docker-compose.e2e.yml, started by scripts/e2e-docker.sh) — nothing is started here.
 */
const docker = !!process.env.E2E_DOCKER;

/** Cheaper bcrypt: hundreds of sign-ins share one server (server/services/users.ts); test users are made here too */
const hashCost = (process.env.PASSWORD_HASH_COST ??= '10');

/** The e2e server's settings (docker-compose.e2e.yml has the same for the containers) */
const serverEnv = {
  NEXT_DIST_DIR: '.next-e2e',
  DATABASE_URL: E2E_DATABASE_URL,
  AUTH_URL: E2E_BASE_URL,
  NEXTAUTH_URL: E2E_BASE_URL,
  AUTH_SECRET: 'e2e-secret-not-for-production-0123456789',
  // Google sign-in off: tests use the local email + password user
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  UPLOAD_DIR: './.e2e-uploads',
  // The fixture site is on localhost — every other private address stays blocked
  FETCH_ALLOW_PRIVATE: 'localhost:3999',
  // Posts on X come from the fixture site (server/extract/x.ts)
  X_SYNDICATION_URL: 'http://localhost:3999',
  X_FX_URL: 'http://localhost:3999/fx',
  X_PAGE_ORIGIN: 'http://localhost:3999/x',
  // Deterministic models instead of Claude / Voyage / Tavily (server/ai/fake.ts)
  AI_PROVIDER: 'fake',
  VISION_CPU_URL: '',
  // The Telegram bot (e2e/telegram*.spec.ts play the bot, or run it against a fake Telegram)
  TELEGRAM_BOT_SECRET: E2E_BOT_SECRET,
  TELEGRAM_BOT_USERNAME: E2E_BOT_USERNAME,
  // Letters go to the e2e Mailpit (e2e/env.ts)
  SMTP_URL: E2E_SMTP_URL,
  MAIL_FROM: 'Total Recall <no-reply@total-recall.local>',
  PASSWORD_HASH_COST: hashCost,
};

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? 'github' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    // Data layer without a browser: schema, full-text search, pgvector, the v2 migration
    { name: 'db', testMatch: /\.db\.spec\.ts/ },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, storageState: STORAGE_STATE },
      dependencies: ['setup'],
      testIgnore: /\.(mobile|db)\.spec\.ts/,
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], storageState: STORAGE_STATE },
      dependencies: ['setup'],
      testMatch: /\.mobile\.spec\.ts/,
    },
  ],
  webServer: docker ? undefined : [
    // A tiny website for link / product capture (e2e/fixtures/site.mjs)
    {
      command: 'node e2e/fixtures/site.mjs',
      url: 'http://localhost:3999/health',
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      // A production build: a dev server compiles pages on first visit and makes tests flaky.
      // E2E_REUSE=1 reuses a server already running on :3002 (skips the build — mind stale code).
      command: `npx next build --webpack && npx next start -p ${E2E_PORT}`,
      // Not /api/health: it needs the DB, which global setup may not have created yet
      url: `${E2E_BASE_URL}/login`,
      reuseExistingServer: !!process.env.E2E_REUSE,
      timeout: 600_000,
      env: { ...serverEnv, REGISTRATION_ENABLED: 'true' },
    },
    {
      // The same build with sign-up closed, as a server is by default. Web servers start in order:
      // the build above is done by now
      command: `npx next start -p ${E2E_CLOSED_PORT}`,
      url: `${E2E_CLOSED_URL}/login`,
      reuseExistingServer: !!process.env.E2E_REUSE,
      timeout: 120_000,
      env: { ...serverEnv, AUTH_URL: E2E_CLOSED_URL, NEXTAUTH_URL: E2E_CLOSED_URL, WORKERS: 'off' },
    },
  ],
});
