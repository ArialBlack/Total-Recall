'use client';

import { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { Button } from '../primitives/Button';
import { Input, Label } from '../primitives/Field';
import { cn } from '../lib/cn';
import { AuthLayout, GoogleIcon } from './LoginScreen';

export interface RegisterScreenProps {
  /** The form: fields `name`, `email`, `password`, `confirm` */
  action?: (formData: FormData) => void;
  loading?: boolean;
  error?: string;
  defaultName?: string;
  defaultEmail?: string;
  /** "Sign up with Google"; hidden when Google sign-in isn't configured */
  googleAction?: () => void;
  googleEnabled?: boolean;
  /** "Already have an account? Sign in" */
  signInHref?: string;
}

/** A new account: name, email and a password twice (shown only while sign-up is open) */
export function RegisterScreen({
  action,
  loading,
  error,
  defaultName,
  defaultEmail,
  googleAction,
  googleEnabled = true,
  signInHref = '/login',
}: RegisterScreenProps) {
  const [show, setShow] = useState(false);
  const bad = cn(error && 'border-danger/60 focus:border-danger focus:ring-danger/10');
  const password = (name: string, label: string) => (
    <div>
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        type={show ? 'text' : 'password'}
        autoComplete="new-password"
        required
        minLength={8}
        size="lg"
        icon={<Lock />}
        className={bad}
        trailing={
          name === 'password' && (
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? 'Hide password' : 'Show password'}
              className="flex size-9 items-center justify-center rounded-lg text-ink-3 hover:text-ink [&_svg]:size-[18px]"
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          )
        }
      />
    </div>
  );

  return (
    <AuthLayout title="Create your account" subtitle="Links, notes, photos and files — found by meaning.">
      {googleEnabled ? (
        <>
          <Button variant="outline" size="lg" block className="mt-8" icon={<GoogleIcon />} onClick={googleAction}>
            Sign up with Google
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
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" autoComplete="name" required maxLength={80} size="lg" icon={<User />} defaultValue={defaultName} />
        </div>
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
        {password('password', 'Password')}
        {password('confirm', 'Repeat the password')}
        <p className="text-[13px] text-ink-3">At least 8 characters.</p>
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" block loading={loading}>
          Create account
        </Button>
      </form>

      <p className="mt-6 text-center text-[13px] text-ink-3">
        Already have an account?{' '}
        <a href={signInHref} className="font-medium text-accent hover:underline">
          Sign in
        </a>
      </p>
    </AuthLayout>
  );
}
