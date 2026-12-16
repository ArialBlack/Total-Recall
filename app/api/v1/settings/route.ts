import { route } from '@/server/http';
import { getSettings, updateSettings } from '@/server/services/settings';

/** GET /api/v1/settings → { timezone?, ai: { summary, tags, category, ocr, web }, instructions: { tagging?, … } } */
export const GET = route(async ({ userId }) => getSettings(userId));

/**
 * PATCH /api/v1/settings → the settings. Body — any of:
 * `timezone` ("Europe/Moscow"; the web app sends the browser's zone), `ai` (switches),
 * `instructions` (≤2000 chars each; null or "" — back to the default).
 */
export const PATCH = route(async ({ req, userId }) => updateSettings(userId, await req.json()));
