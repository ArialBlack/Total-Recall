import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Contact } from '@/ui/types';
import { notFound } from '../http';

/* ───────────── Validation ───────────── */

const name = z.string().trim().min(1, 'A contact needs a name').max(100);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((s) => s || null);
const relation = optional(60);
const phone = optional(40);

export const contactCreateSchema = z.object({ name, relation: relation.optional(), phone: phone.optional() }).strict();
export const contactPatchSchema = z.object({ name, relation, phone }).partial().strict();

/** The address book from a phone: matched by the phone's own id; the user's relation notes stay */
export const contactSyncSchema = z
  .object({
    contacts: z
      .array(z.object({ externalId: z.string().trim().min(1).max(200), name, phone: phone.optional() }).strict())
      .max(5000),
  })
  .strict();

export const contactQuerySchema = z.object({ q: z.string().trim().max(100).optional() }).strict();

/* ───────────── Reading ───────────── */

const select = { id: true, name: true, avatar: true, relation: true, phone: true, source: true } satisfies Prisma.ContactSelect;

function toView(c: Prisma.ContactGetPayload<{ select: typeof select }>): Contact {
  return {
    id: c.id,
    name: c.name,
    avatar: c.avatar ?? undefined,
    relation: c.relation ?? undefined,
    phone: c.phone ?? undefined,
    source: c.source,
  };
}

/** By name; `q` finds a part of the name or the relation ("sister") */
export async function listContacts(userId: string, q?: string): Promise<Contact[]> {
  const rows = await prisma.contact.findMany({
    where: {
      userId,
      ...(q
        ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { relation: { contains: q, mode: 'insensitive' } }] }
        : {}),
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select,
  });
  return rows.map(toView);
}

/* ───────────── Writing ───────────── */

export async function createContact(userId: string, input: unknown): Promise<Contact> {
  const data = contactCreateSchema.parse(input);
  return toView(await prisma.contact.create({ data: { userId, source: 'manual', ...data }, select }));
}

export async function updateContact(userId: string, contactId: string, input: unknown): Promise<Contact> {
  const patch = contactPatchSchema.parse(input);
  const { count } = await prisma.contact.updateMany({ where: { id: contactId, userId }, data: patch });
  if (!count) throw notFound('Contact not found');
  return toView(await prisma.contact.findUniqueOrThrow({ where: { id: contactId }, select }));
}

/** The contact leaves every memory it was on; the memories stay */
export async function deleteContact(userId: string, contactId: string) {
  const { count } = await prisma.contact.deleteMany({ where: { id: contactId, userId } });
  if (!count) throw notFound('Contact not found');
}

/**
 * Upsert from the phone by `externalId`: new ones are created, known ones get the phone's name
 * and number. Contacts missing from the batch are kept — a sync may come in parts.
 */
export async function syncContacts(userId: string, input: unknown) {
  const { contacts } = contactSyncSchema.parse(input);
  // The last entry wins when the batch repeats an id
  const byId = new Map(contacts.map((c) => [c.externalId, c]));
  const known = new Set(
    (
      await prisma.contact.findMany({ where: { userId, externalId: { in: [...byId.keys()] } }, select: { externalId: true } })
    ).map((c) => c.externalId),
  );
  await prisma.$transaction(
    [...byId.values()].map((c) =>
      prisma.contact.upsert({
        where: { userId_externalId: { userId, externalId: c.externalId } },
        create: { userId, externalId: c.externalId, name: c.name, phone: c.phone ?? null, source: 'phone' },
        update: { name: c.name, ...(c.phone !== undefined ? { phone: c.phone } : {}) },
      }),
    ),
  );
  return { created: byId.size - known.size, updated: known.size };
}
