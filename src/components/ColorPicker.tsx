'use client';

import { Palette } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { cx } from '@/components/ui';
import { isValidHexColor, PRESET_COLORS, normalizeHexColor } from '@/lib/colors';

interface ColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  size?: 'sm' | 'md';
  disabledColors?: string[];
}

export function ColorPicker({
  value,
  onChange,
  size = 'md',
  disabledColors,
}: ColorPickerProps) {
  const { t } = useAppPreferences();
  const dim = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';
  const normalizedValue = normalizeHexColor(value);
  const isPreset = PRESET_COLORS.some((c) => c.toLowerCase() === value.trim().toLowerCase());
  const [hexDraft, setHexDraft] = useState(normalizedValue);

  const takenSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of disabledColors || []) {
      if (isValidHexColor(c)) {
        set.add(normalizeHexColor(c));
      }
    }
    return set;
  }, [disabledColors]);

  useEffect(() => {
    setHexDraft(normalizeHexColor(value));
  }, [value]);

  const handleHexChange = (raw: string) => {
    setHexDraft(raw);
    const trimmed = raw.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
      onChange(trimmed.toLowerCase());
    }
  };

  const draftTaken =
    (isValidHexColor(hexDraft) && takenSet.has(normalizeHexColor(hexDraft))) ||
    takenSet.has(normalizedValue);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2" role="radiogroup">
        {PRESET_COLORS.map((c) => {
          const normC = c.toLowerCase();
          const selected = value.trim().toLowerCase() === normC;
          const taken = takenSet.has(normC);
          return (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={taken || undefined}
              disabled={taken}
              title={taken ? t('colorAlreadyTaken') : c}
              aria-label={
                taken
                  ? `${c} — ${t('colorAlreadyTaken')}`
                  : `Select colour ${c}`
              }
              onClick={() => {
                if (!taken) onChange(c);
              }}
              className={cx(
                dim,
                'relative rounded-full border border-black/15 dark:border-white/20 transition-transform overflow-hidden',
                taken
                  ? 'opacity-25 cursor-not-allowed'
                  : selected
                  ? 'scale-110 ring-2 ring-brand-700 ring-offset-2 ring-offset-white dark:ring-teal-400 dark:ring-offset-[#161d27] cursor-pointer'
                  : 'opacity-85 hover:opacity-100 hover:scale-105 cursor-pointer'
              )}
              style={{ backgroundColor: c }}
            >
              {taken ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                >
                  <span className="h-[1.5px] w-full -rotate-45 bg-slate-900/75 dark:bg-white/85" />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label
          className={cx(
            'relative inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer select-none',
            !isPreset
              ? 'border-brand-700 bg-brand-50 text-brand-800 ring-1 ring-brand-700 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200 dark:ring-teal-500'
              : 'border-slate-300 bg-white text-slate-700 hover:border-brand-600 hover:bg-brand-50/60 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-300 dark:hover:bg-teal-950/40'
          )}
        >
          <input
            type="color"
            value={normalizedValue}
            onChange={(e) => onChange(e.target.value)}
            aria-label={t('customColorBtn')}
            className="sr-only"
          />
          <span
            className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20 shrink-0"
            style={{ backgroundColor: normalizedValue }}
          />
          <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t('customColorBtn')}</span>
        </label>

        <input
          type="text"
          value={hexDraft}
          maxLength={7}
          onChange={(e) => handleHexChange(e.target.value)}
          aria-label="Hex colour"
          placeholder="#3b82f6"
          className={cx(
            'h-7 w-24 rounded-lg border bg-white px-2 font-mono text-xs text-slate-800 focus:outline-none dark:bg-[#131922] dark:text-slate-200',
            draftTaken
              ? 'border-red-500 focus:border-red-600 dark:border-red-500 dark:focus:border-red-400'
              : 'border-slate-300 focus:border-brand-700 dark:border-[#2c384a] dark:focus:border-teal-500'
          )}
        />
      </div>

      {draftTaken ? (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {t('colorAlreadyTaken')}
        </p>
      ) : null}
    </div>
  );
}
