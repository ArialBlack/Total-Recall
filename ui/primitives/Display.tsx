import type { ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '../lib/cn';

/** Memory tag. variant="suggested" — proposed by AI, not yet accepted */
export function Tag({
  children,
  variant = 'default',
  onRemove,
  onClick,
  size = 'md',
}: {
  children: ReactNode;
  variant?: 'default' | 'suggested' | 'active';
  onRemove?: () => void;
  onClick?: () => void;
  size?: 'sm' | 'md';
}) {
  const Comp = onClick ? 'button' : 'span';
  return (
    <Comp
      onClick={onClick}
      className={cn(
        'group inline-flex items-center gap-1 rounded-full font-medium transition-colors',
        size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-[13px]',
        variant === 'default' && 'bg-surface-2 text-ink-2',
        variant === 'default' && onClick && 'hover:bg-surface-3 hover:text-ink',
        variant === 'active' && 'bg-ink text-canvas',
        variant === 'suggested' &&
          'border border-dashed border-line-strong text-ink-3 hover:border-accent hover:bg-accent-soft hover:text-accent'
      )}
    >
      {variant === 'suggested' && <Plus className="size-3" />}
      <span className="opacity-60">#</span>
      {children}
      {onRemove && (
        <span
          role="button"
          aria-label={typeof children === 'string' ? `Remove tag ${children}` : 'Remove tag'}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="-mr-1 ml-0.5 rounded-full p-0.5 opacity-50 hover:bg-surface-3 hover:opacity-100"
        >
          <X className="size-3" />
        </span>
      )}
    </Comp>
  );
}

/** Filter pill */
export function Chip({
  children,
  selected,
  onClick,
  icon,
  count,
}: {
  children: ReactNode;
  selected?: boolean;
  onClick?: () => void;
  icon?: ReactNode;
  count?: number;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-all',
        '[&_svg]:size-3.5',
        selected
          ? 'border-ink bg-ink text-canvas'
          : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
      )}
    >
      {icon}
      {children}
      {count !== undefined && <span className={cn('tabular-nums', selected ? 'opacity-70' : 'text-ink-3')}>{count}</span>}
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'accent' | 'success' | 'danger';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-2xs font-semibold uppercase tracking-wide [&_svg]:size-3',
        tone === 'neutral' && 'bg-surface-2 text-ink-2',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'success' && 'bg-success-soft text-success',
        tone === 'danger' && 'bg-danger-soft text-danger',
        className
      )}
    >
      {children}
    </span>
  );
}

export function Avatar({ name, src, size = 32 }: { name: string; src?: string; size?: number }) {
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return src ? (
    <img src={src} alt={name} width={size} height={size} className="shrink-0 rounded-full object-cover" />
  ) : (
    <span
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-kind-image font-semibold text-white"
    >
      {initials}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line bg-surface px-1 font-sans text-2xs font-medium text-ink-3">
      {children}
    </kbd>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cn('relative overflow-hidden rounded-lg bg-surface-2', className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-surface-3/60 to-transparent" />
    </div>
  );
}

/** Segmented control (view, theme, etc.) */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label?: string; icon?: ReactNode; title?: string }[];
  size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" className="inline-flex rounded-xl bg-surface-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          title={o.title ?? o.label}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-all [&_svg]:size-4',
            size === 'sm' ? 'h-7 px-2 text-xs' : 'h-8 px-3 text-[13px]',
            value === o.value ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-accent-soft text-accent [&_svg]:size-7">
        {icon}
      </div>
      <h3 className="font-display text-xl font-semibold text-ink">{title}</h3>
      {description && <p className="mt-2 max-w-sm text-sm leading-6 text-ink-3">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[13px] font-semibold uppercase tracking-wider text-ink-3">{children}</h2>
      {action}
    </div>
  );
}
