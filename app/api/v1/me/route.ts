import { prisma } from '@/lib/prisma';
import { signOut } from '@/lib/auth';
import { notFound, route } from '@/server/http';
import { deleteAccount, updateProfile } from '@/server/services/account';

/**
 * GET /api/v1/me → { name, email } — who the session or the API token belongs to
 * (the extension's "Check connection")
 */
export const GET = route(async ({ userId }) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  if (!user) throw notFound('User not found');
  return { name: user.name ?? undefined, email: user.email };
});

/** PATCH /api/v1/me { name } → Profile */
export const PATCH = route(async ({ req, userId }) => updateProfile(userId, await req.json()), { sessionOnly: true });

/**
 * DELETE /api/v1/me { confirm: "delete", password? } — the account with all its memories and
 * files. 204; this browser is signed out, other sessions and API tokens stop working.
 */
export const DELETE = route(
  async ({ req, userId }) => {
    await deleteAccount(userId, await req.json());
    await signOut({ redirect: false });
    return new Response(null, { status: 204 });
  },
  { sessionOnly: true }
);
