'use client';

import { useState, type ReactNode } from 'react';
import { CheckCircle2, Eye, EyeOff, Lock, Mail, Search, Send, Sparkles } from 'lucide-react';
import { Logo } from '../layout/AppShell';
import { Button } from '../primitives/Button';
import { Input, Label } from '../primitives/Field';
import { photo } from '../mocks/data';
import { cn } from '../lib/cn';

export interface LoginScreenProps {
  error?: string;
  loading?: boolean;
  /** Registration is temporarily closed (REGISTRATION_ENABLED = false) */
  registrationEnabled?: boolean;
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

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10l3.7-2.9z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4z" />
    </svg>
  );
}

const collage = [
  { src: photo('lisbon', 400, 520), cls: 'left-[6%] top-[10%] w-[38%] -rotate-6' },
  { src: photo('kyoto', 400, 300), cls: 'right-[6%] top-[6%] w-[44%] rotate-3' },
  { src: photo('bread', 400, 400), cls: 'left-[14%] bottom-[12%] w-[34%] rotate-2' },
  { src: photo('snow', 400, 500), cls: 'right-[10%] bottom-[8%] w-[36%] -rotate-3' },
];

/** The page around the sign-in forms: the form on the left, the illustration on the right */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1fr_1.1fr]">
      {/* Form */}
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="font-display text-[32px] font-semibold leading-tight tracking-tight text-ink">{title}</h1>
          {subtitle && <p className="mt-2 text-[15px] text-ink-3">{subtitle}</p>}
          {children}
        </div>
        <p className="text-center text-xs text-ink-3 lg:text-left">© 2026 Total Recall</p>
      </div>
      <Illustration />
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
  registrationEnabled = false,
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
            {registrationEnabled ? (
              <>
                No account yet?{' '}
                <a href="#" className="font-medium text-accent hover:underline">
                  Create one
                </a>
              </>
            ) : (
              'Registration is temporarily closed'
            )}
          </p>
    </AuthLayout>
  );
}

function Illustration() {
  return (
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-accent-soft via-surface-2 to-kind-image-soft lg:block">
        {collage.map((c, i) => (
          <div key={i} className={cn('absolute overflow-hidden rounded-3xl border-[6px] border-surface shadow-pop', c.cls)}>
            <img src={c.src} alt="" className="w-full object-cover" />
          </div>
        ))}
        <div className="absolute left-1/2 top-1/2 w-[min(440px,80%)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-line bg-surface/95 p-5 shadow-pop backdrop-blur">
          <div className="flex items-center gap-3 rounded-2xl border border-line bg-canvas px-4 py-3 text-sm text-ink-2">
            <Search className="size-4 text-ink-3" />
            where did we eat ramen in Osaka?
          </div>
          <div className="mt-4 flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Sparkles className="size-3.5" />
            </span>
            <p className="text-sm leading-6 text-ink-2">
              At <strong className="font-semibold text-ink">Ichiran by Dotonbori</strong> — you saved a photo of the
              receipt on April 14 and wrote “best tonkotsu of my life”.
            </p>
          </div>
          <div className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-xs text-ink-3">
            <Send className="size-3.5" />
            Save from Telegram, your browser, or right here
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-canvas via-canvas/85 to-transparent pb-10 pt-28 text-center">
          <p className="font-display text-2xl font-semibold text-ink">Everything that matters, in one place.</p>
          <p className="mt-1 text-sm text-ink-3">Found by meaning, not by keywords.</p>
        </div>
      </div>
  );
}
