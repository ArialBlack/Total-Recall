import { route } from '@/server/http';
import { deleteContact, updateContact } from '@/server/services/contacts';

/** PATCH /api/v1/contacts/:id, body: { name?, relation?, phone? } → Contact */
export const PATCH = route<{ id: string }>(async ({ req, userId, params }) => updateContact(userId, params.id, await req.json()));

/** DELETE /api/v1/contacts/:id → 204 (it leaves the memories it was on) */
export const DELETE = route<{ id: string }>(async ({ userId, params }) => {
  await deleteContact(userId, params.id);
});
