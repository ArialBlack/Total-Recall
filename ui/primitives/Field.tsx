import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

const fieldBase =
  'w-full rounded-xl border border-line bg-surface text-ink placeholder:text-ink-3 transition-colors ' +
  'hover:border-line-strong focus:border-accent/60 focus:outline-none focus:ring-4 focus:ring-accent/10';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  icon?: ReactNode;
  trailing?: ReactNode;
  size?: 'md' | 'lg';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { icon, trailing, size = 'md', className, ...props },
  ref
) {
  return (
    <div className="relative flex items-center">
      {icon && (
        <span className="pointer-events-none absolute left-3.5 z-10 text-ink-3 [&_svg]:size-[18px]">{icon}</span>
      )}
      <input
        ref={ref}
        className={cn(
          fieldBase,
          size === 'md' ? 'h-10 px-3.5 text-sm' : 'h-12 px-4 text-[15px]',
          icon && (size === 'md' ? 'pl-10' : 'pl-11'),
          trailing && 'pr-12',
          className
        )}
        {...props}
      />
      {trailing && <span className="absolute right-2 z-10 flex items-center">{trailing}</span>}
    </div>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(fieldBase, 'min-h-[96px] resize-y px-3.5 py-2.5 text-sm leading-6', className)}
        {...props}
      />
    );
  }
);

export function Label({ children, hint, htmlFor }: { children: ReactNode; hint?: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px] font-medium text-ink">
      <span>{children}</span>
      {hint && <span className="text-xs font-normal text-ink-3">{hint}</span>}
    </label>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange?.(!checked)}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors',
        checked ? 'bg-accent' : 'bg-surface-3'
      )}
    >
      <span
        className={cn(
          'inline-block size-5 rounded-full bg-white shadow-card transition-transform',
          checked ? 'translate-x-[18px]' : 'translate-x-0.5'
        )}
      />
    </button>
  );
}
