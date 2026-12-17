import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';
import Credentials from 'next-auth/providers/credentials';
import { PrismaAdapter } from '@auth/prisma-adapter';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from './prisma';
import { authConfig } from './auth.config';
import { registrationEnabled } from './constants/auth';
import { LIMITS, hit, reset, retryAfter } from '@/server/rate-limit';

/** The failed-sign-in counter of an email */
export const signInKey = (email: string) => `sign-in:${email.trim().toLowerCase()}`;

const googleId = process.env.AUTH_GOOGLE_ID ?? process.env.GOOGLE_CLIENT_ID;
const googleSecret = process.env.AUTH_GOOGLE_SECRET ?? process.env.GOOGLE_CLIENT_SECRET;

/** Google sign-in is offered only when its keys are configured */
export const googleEnabled = Boolean(googleId && googleSecret);

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const sessionVersionOf = async (id: string) =>
  (await prisma.user.findUnique({ where: { id }, select: { sessionVersion: true } }))?.sessionVersion;

export const { handlers, auth, signIn, signOut, unstable_update: refreshSession } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
  providers: [
    ...(googleEnabled ? [Google({ clientId: googleId, clientSecret: googleSecret })] : []),
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        // Password guessing: after 10 failures an email is locked for 15 minutes
        const key = signInKey(parsed.data.email);
        if (retryAfter(key, LIMITS.signIn)) return null;
        const user = await prisma.user.findFirst({
          where: { email: { equals: parsed.data.email, mode: 'insensitive' } },
        });
        const ok = !!user?.password && (await bcrypt.compare(parsed.data.password, user.password));
        if (!user || !ok) {
          hit(key);
          return null;
        }
        reset(key);
        return { id: user.id, email: user.email, name: user.name, image: user.image };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    /**
     * Sessions are JWTs: nothing to delete on the server. The token carries the user's
     * sessionVersion; a password change or reset raises it and a deleted user has none — such
     * tokens stop working. refreshSession() (after the user changed their own password) moves
     * this device's token to the new version.
     */
    async jwt({ token, user, trigger }) {
      if (user?.id) {
        token.id = user.id;
        token.sv = (await sessionVersionOf(user.id)) ?? 0;
        return token;
      }
      if (typeof token.id !== 'string') return token;
      const current = await sessionVersionOf(token.id);
      if (current === undefined) return null;
      if (trigger === 'update') token.sv = current;
      return current === (token.sv ?? 0) ? token : null;
    },
    async signIn({ user, account }) {
      // While registration is closed, Google must not create new users
      // (the adapter creates a User on the first Google sign-in)
      if (registrationEnabled() || account?.provider === 'credentials') return true;
      if (!user.email) return false;
      const existing = await prisma.user.findUnique({ where: { email: user.email }, select: { id: true } });
      return Boolean(existing);
    },
  },
});
