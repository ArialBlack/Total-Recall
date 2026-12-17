/**
 * Settings shared by playwright.config.ts, global setup and specs.
 * E2E runs against its own database and dev server — never the dev data on :3001.
 */
export const E2E_PORT = 3002;
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
/**
 * The main e2e server has sign-up open (REGISTRATION_ENABLED=true); a second one, from the same build
 * and database, runs without it: how a server is by default (e2e/registration.spec.ts)
 */
export const E2E_CLOSED_PORT = 3004;
export const E2E_CLOSED_URL = `http://localhost:${E2E_CLOSED_PORT}`;

const PG = process.env.E2E_PG_URL ?? 'postgresql://postgres:postgres@localhost:7432';
export const E2E_DB_NAME = 'total_recall_test';
export const E2E_DATABASE_URL = `${PG}/${E2E_DB_NAME}`;
/** Maintenance DB to create the test DB from */
export const E2E_ADMIN_URL = `${PG}/postgres`;
/** URL of another scratch database on the same server (data-layer tests) */
export const dbUrl = (name: string) => `${PG}/${name}`;

/** Local email + password user: tests never depend on Google */
export const TEST_USER = {
  email: 'e2e@total-recall.local',
  password: 'e2e-password-123',
  name: 'E2E Tester',
};

export const STORAGE_STATE = 'e2e/.auth/user.json';

/** The Telegram bot's shared secret and name on the e2e server (playwright.config.ts, docker-compose.e2e.yml) */
export const E2E_BOT_SECRET = 'e2e-bot-secret-0123456789';
export const E2E_BOT_USERNAME = 'TotalRecallTestBot';

/**
 * Mailpit of the e2e stack (docker-compose.e2e.yml): the server sends over SMTP, tests read the
 * letters over its API. Outside docker start it with
 * `docker compose -f docker-compose.local.yml -f docker-compose.e2e.yml up -d mailpit`.
 */
export const E2E_MAILPIT_URL = 'http://localhost:8026';
export const E2E_SMTP_URL = 'smtp://localhost:1026';
