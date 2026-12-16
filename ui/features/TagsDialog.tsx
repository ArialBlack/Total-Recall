'use client';

import { useState } from 'react';
import { Hash } from 'lucide-react';
import { plural } from '../lib/format';
import { useResetOn } from '../lib/hooks';
import { Dialog } from '../primitives/Overlay';
import { Button } from '../primitives/Button';
import { Input } from '../primitives/Field';
import { Tag } from '../primitives/Display';

/** "Travel, ideas  lamps" → ["travel", "ideas", "lamps"] */
export function parseTags(text: string) {
  return [...new Set(text.split(/[,\s]+/).map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean))];
}

/** Add tags to several memories at once (selection bar) */
export function TagsDialog({
  open,
  onClose,
  count,
  suggestions = [],
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  count: number;
  /** Existing tags to pick from */
  suggestions?: string[];
  onDone?: (tags: string[]) => void;
}) {
  const [text, setText] = useState('');
  useResetOn(open, () => {
    if (open) setText('');
  });
  const tags = parseTags(text);
  const add = (t: string) => setText((s) => (parseTags(s).includes(t) ? s : `${s.trim() ? `${s.trim()}, ` : ''}${t}`));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Add tags"
      description={`${count} ${plural(count, 'memory', 'memories', 'memories')}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!tags.length}
            onClick={() => {
              onDone?.(tags);
              onClose();
            }}
          >
            Add tags
          </Button>
        </>
      }
    >
      <Input
        autoFocus
        icon={<Hash />}
        aria-label="Tags"
        placeholder="travel, ideas"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && tags.length) {
            onDone?.(tags);
            onClose();
          }
        }}
      />
      {suggestions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {suggestions.slice(0, 12).map((t) => (
            <Tag key={t} variant={tags.includes(t) ? 'active' : 'default'} onClick={() => add(t)}>
              {t}
            </Tag>
          ))}
        </div>
      )}
    </Dialog>
  );
}
