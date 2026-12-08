'use client';

import { PRESET_COLORS } from '@/lib/colors';
import { cx } from '@/components/ui';

interface ColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  size?: 'sm' | 'md';
}

export function ColorPicker({ value, onChange, size = 'md' }: ColorPickerProps) {
  const dim = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';

  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup">
      {PRESET_COLORS.map((c) => {
        const selected = value.toLowerCase() === c.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`Select colour ${c}`}
            onClick={() => onChange(c)}
            className={cx(
              dim,
              'rounded-full border border-black/15 dark:border-white/20 transition-transform cursor-pointer',
              selected
                ? 'scale-110 ring-2 ring-brand-700 ring-offset-2 ring-offset-white dark:ring-teal-400 dark:ring-offset-[#161d27]'
                : 'opacity-85 hover:opacity-100 hover:scale-105'
            )}
            style={{ backgroundColor: c }}
          />
        );
      })}
    </div>
  );
}
