/**
 * Sign-up — the /register form, and a new user from a first Google sign-in — is open only with
 * REGISTRATION_ENABLED=true. Unset (the default) it is closed: only existing users sign in, and the
 * first one comes from `npm run user:create`. Read on every request: changing it needs no rebuild.
 */
export const registrationEnabled = () => process.env.REGISTRATION_ENABLED?.trim().toLowerCase() === 'true';
