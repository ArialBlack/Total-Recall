import { route } from '@/server/http';
import { syncContacts } from '@/server/services/contacts';

/**
 * POST /api/v1/contacts/sync — the phone's address book (mobile app), up to 5000 at a time:
 * { contacts: [{ externalId, name, phone? }] } → { created, updated }.
 * Upsert by externalId; the ones not sent are kept.
 */
export const POST = route(async ({ req, userId }) => syncContacts(userId, await req.json()));
