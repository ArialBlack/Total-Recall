import {
  FileText,
  Globe,
  Image as ImageIcon,
  NotebookPen,
  Send,
  Smartphone,
  Puzzle,
  Upload,
  ShoppingBag,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { MemoryKind, MemorySource } from '../types';
import { cn } from '../lib/cn';

export const kindMeta: Record<MemoryKind, { label: string; plural: string; icon: LucideIcon; fg: string; bg: string }> = {
  link: { label: 'Link', plural: 'Links', icon: Globe, fg: 'text-kind-link', bg: 'bg-kind-link-soft' },
  note: { label: 'Note', plural: 'Notes', icon: NotebookPen, fg: 'text-kind-note', bg: 'bg-kind-note-soft' },
  image: { label: 'Photo', plural: 'Photos', icon: ImageIcon, fg: 'text-kind-image', bg: 'bg-kind-image-soft' },
  file: { label: 'File', plural: 'Files', icon: FileText, fg: 'text-kind-file', bg: 'bg-kind-file-soft' },
  product: { label: 'Product', plural: 'Shopping', icon: ShoppingBag, fg: 'text-kind-shop', bg: 'bg-kind-shop-soft' },
  answer: { label: 'AI answer', plural: 'AI answers', icon: Sparkles, fg: 'text-accent', bg: 'bg-accent-soft' },
};

/** Order of kinds in filters */
export const kindOrder: MemoryKind[] = ['link', 'note', 'image', 'product', 'file', 'answer'];

export const sourceMeta: Record<MemorySource, { label: string; icon: LucideIcon }> = {
  web: { label: 'Added on the web', icon: Globe },
  telegram: { label: 'From Telegram', icon: Send },
  extension: { label: 'From browser extension', icon: Puzzle },
  android: { label: 'From the Android app', icon: Smartphone },
  upload: { label: 'Uploaded', icon: Upload },
  ai: { label: 'Saved from AI answer', icon: Sparkles },
};

export function KindIcon({ kind, size = 'md', className }: { kind: MemoryKind; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const meta = kindMeta[kind];
  const Icon = meta.icon;
  return (
    <span
      title={meta.label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        meta.bg,
        meta.fg,
        size === 'sm' && 'size-6 rounded-md [&_svg]:size-3.5',
        size === 'md' && 'size-8 rounded-lg [&_svg]:size-4',
        size === 'lg' && 'size-11 rounded-xl [&_svg]:size-5',
        className
      )}
    >
      <Icon />
    </span>
  );
}
