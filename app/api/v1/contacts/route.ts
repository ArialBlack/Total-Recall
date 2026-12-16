import { route } from '@/server/http';
import { contactQuerySchema, createContact, listContacts } from '@/server/services/contacts';

/** GET /api/v1/contacts[?q=name or relation] → Contact[] by name */
export const GET = route(async ({ req, userId }) => {
  const { q } = contactQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return listContacts(userId, q || undefined);
});

/** POST /api/v1/contacts, body: { name, relation?, phone? } → 201 Contact */
export const POST = route(async ({ req, userId }) => Response.json(await createContact(userId, await req.json()), { status: 201 }));
