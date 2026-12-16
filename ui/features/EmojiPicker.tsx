'use client';

import { useState } from 'react';
import { cn } from '../lib/cn';

const groups: { label: string; emojis: string[] }[] = [
  { label: 'Frequent', emojis: ['📁', '✨', '⭐', '❤️', '🔥', '💡', '📌', '🎯', '🧠', '🗂️'] },
  { label: 'Places', emojis: ['🧭', '✈️', '🏔️', '🏖️', '🗺️', '🏡', '🏙️', '🚗', '⛺', '🌍'] },
  { label: 'Work', emojis: ['⚙️', '💻', '📚', '📝', '💼', '📈', '🧾', '🔧', '🎓', '🧪'] },
  { label: 'Life', emojis: ['🍋', '☕', '🍳', '🎵', '🎬', '📷', '🎨', '🌱', '🐾', '🎁'] },
  { label: 'People', emojis: ['👨‍👩‍👧', '👶', '💑', '🤝', '🎉', '🥂', '🏃', '🧘', '💪', '🙏'] },
];

/** Compact emoji picker for collections */
export function EmojiPicker({ value, onChange }: { value: string; onChange: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Choose emoji"
        className="flex size-10 items-center justify-center rounded-xl bg-surface-2 text-xl transition-colors hover:bg-surface-3"
      >
        {value}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 w-[296px] animate-scale-in rounded-2xl border border-line bg-surface p-3 shadow-pop">
          {groups.map((g) => (
            <div key={g.label} className="mb-2 last:mb-0">
              <div className="mb-1 px-1 text-2xs font-semibold uppercase tracking-wider text-ink-3">{g.label}</div>
              <div className="grid grid-cols-10 gap-0.5">
                {g.emojis.map((e) => (
                  <button
                    key={e}
                    onClick={() => {
                      onChange(e);
                      setOpen(false);
                    }}
                    className={cn(
                      'flex size-[26px] items-center justify-center rounded-md text-lg hover:bg-surface-2',
                      value === e && 'bg-accent-soft'
                    )}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
