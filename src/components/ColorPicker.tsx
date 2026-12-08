'use client';

import { PRESET_COLORS } from '@/lib/colors';

interface ColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  size?: 'sm' | 'md';
}

export function ColorPicker({ value, onChange, size = 'md' }: ColorPickerProps) {
  const dim = size === 'sm' ? 'w-5 h-5' : 'w-6 h-6';
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {PRESET_COLORS.map((c) => {
        const selected = value.toLowerCase() === c.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={`Select colour ${c}`}
            className={`${dim} rounded-full transition-transform cursor-pointer ${
              selected ? 'scale-110 ring-2 ring-[var(--foreground)] ring-offset-2 ring-offset-[var(--card)]' : 'opacity-85 hover:opacity-100 hover:scale-105'
            }`}
            style={{ backgroundColor: c }}
          />
        );
      })}
    </div>
  );
}
