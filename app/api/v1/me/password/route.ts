import { refreshSession } from '@/lib/auth';
import { route } from '@/server/http';
import { changePassword } from '@/server/services/account';

/**
 * POST /api/v1/me/password { current?, password } → Profile. Other sessions of the account end;
 * this browser's session moves to the new password.
 */
export const POST = route(
  async ({ req, userId }) => {
    const profile = await changePassword(userId, await req.json());
    await refreshSession({});
    return profile;
  },
  { sessionOnly: true }
);
