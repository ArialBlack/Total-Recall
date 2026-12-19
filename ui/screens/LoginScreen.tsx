'use client';

import { useState, type ReactNode } from 'react';
import { CheckCircle2, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { WireTerrain, TERRAIN_BACKGROUND } from '../layout/WireTerrain';
import { Button } from '../primitives/Button';
import { Input, Label } from '../primitives/Field';
import { cn } from '../lib/cn';
import logo from '../assets/logo.png';

export interface LoginScreenProps {
  error?: string;
  loading?: boolean;
  /** "No account yet? Create one" — only while sign-up is open (REGISTRATION_ENABLED=true) */
  registerHref?: string;
  /** Email to prefill (e.g. after a failed attempt) */
  defaultEmail?: string;
  /** Email + password form; receives fields `email` and `password` */
  action?: (formData: FormData) => void;
  /** "Sign in with Google"; hidden when Google sign-in isn't configured */
  googleAction?: () => void;
  googleEnabled?: boolean;
  /** "Forgot password?"; hidden when the server can't send email */
  forgotPasswordHref?: string;
  /** A word above the form: signed out, password changed, account deleted */
  notice?: string;
}

export function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10l3.7-2.9z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z" />
    </svg>
  );
}

/**
 * The page around the sign-in forms: a flight over a neon landscape, and the
 * form on a dark glass card — on the left on wide screens, so the sun stays in sight.
 * Always dark, whatever theme the app is in.
 */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="auth-scene dark relative min-h-screen text-ink"style={{ backgroundColor: TERRAIN_BACKGROUND }}>
      <WireTerrain className="fixed inset-0" />
      {/* keeps the form readable over the lines */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[#0B0420]/45 lg:bg-transparent lg:bg-gradient-to-r lg:from-[#0B0420]/85 lg:via-[#0B0420]/25 lg:to-transparent"
      />
      <div className="relative flex min-h-screen flex-col px-4 py-6 sm:px-10 lg:px-[6vw]">
        <div className="flex flex-1 items-center justify-center py-4 lg:justify-start">
          <div className="w-full max-w-[420px] rounded-[28px] border border-white/10 bg-[#120a2c]/75 p-7 shadow-[0_30px_90px_-25px_rgba(255,43,214,0.45)] backdrop-blur-xl sm:p-9">
            <div className="flex items-center gap-3">
              <img
                src={logo.src}
                width={44}
                height={44}
                alt=""
                className="size-11 rounded-xl shadow-[0_0_28px_rgba(255,120,60,0.45)] ring-1 ring-white/15"
              />
              <span className="font-display text-[20px] font-semibold tracking-tight text-white">Total Recall</span>
            </div>
            <h1 className="mt-8 font-display text-[30px] font-semibold leading-tight tracking-tight text-white">{title}</h1>
            {subtitle && <p className="mt-2 text-[15px] text-white/60">{subtitle}</p>}
            {children}
          </div>
        </div>
        <footer className="flex flex-col items-center gap-1 text-center lg:flex-row lg:items-end lg:justify-between lg:text-left">
          <p className="text-xs text-white/45">© 2026 Total Recall</p>
          <p className="hidden font-display text-lg text-white/85 [text-shadow:0_2px_14px_rgba(0,0,0,0.9)] lg:block">
            Everything that matters, in one place. <span className="text-white/55">Found by meaning, not by keywords.</span>
          </p>
        </footer>
      </div>
    </div>
  );
}

/** A green word above a form ("Check your inbox", "Password changed") */
export function AuthNotice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="mt-6 flex gap-2.5 rounded-2xl border border-success/30 bg-success/10 px-4 py-3 text-[13px] leading-5 text-ink-2">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
      <div>{children}</div>
    </div>
  );
}

export function LoginScreen({
  error,
  loading,
  registerHref,
  defaultEmail,
  action,
  googleAction,
  googleEnabled = true,
  forgotPasswordHref,
  notice,
}: LoginScreenProps) {
  const [show, setShow] = useState(false);

  return (
    <AuthLayout title="Welcome back" subtitle="Your memory is waiting. Sign in to continue.">
          {notice && <AuthNotice>{notice}</AuthNotice>}

          {googleEnabled ? (
            <>
              <Button variant="outline" size="lg" block className="mt-8" icon={<GoogleIcon />} onClick={googleAction}>
                Sign in with Google
              </Button>

              <div className="my-6 flex items-center gap-3 text-xs text-ink-3">
                <span className="h-px flex-1 bg-line" />
                or with email
                <span className="h-px flex-1 bg-line" />
              </div>
            </>
          ) : (
            <div className="mt-8" />
          )}

          <form className="space-y-4" action={action} onSubmit={action ? undefined : (e) => e.preventDefault()}>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                size="lg"
                icon={<Mail />}
                placeholder="you@example.com"
                defaultValue={defaultEmail}
              />
            </div>
            <div>
              <Label
                htmlFor="password"
                hint={
                  forgotPasswordHref && (
                    <a href={forgotPasswordHref} className="text-accent hover:underline">
                      Forgot password?
                    </a>
                  )
                }
              >
                Password
              </Label>
              <Input
                id="password"
                name="password"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                required
                size="lg"
                icon={<Lock />}
                placeholder="••••••••"
                className={cn(error && 'border-danger/60 focus:border-danger focus:ring-danger/10')}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShow((s) => !s)}
                    aria-label={show ? 'Hide password' : 'Show password'}
                    className="flex size-9 items-center justify-center rounded-lg text-ink-3 hover:text-ink [&_svg]:size-[18px]"
                  >
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                }
              />
              {error && <p className="mt-1.5 text-[13px] text-danger">{error}</p>}
            </div>
            <Button type="submit" size="lg" block loading={loading}>
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-center text-[13px] text-ink-3">
            {registerHref ? (
              <>
                No account yet?{' '}
                <a href={registerHref} className="font-medium text-accent hover:underline">
                  Create one
                </a>
              </>
            ) : (
              'Registration is closed'
            )}
          </p>
    </AuthLayout>
  );
}
