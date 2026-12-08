'use client';

import { X } from 'lucide-react';
import { useEffect } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { Card } from '@/components/ui';
import { formatDateSpan, formatDateWithDay, formatMinutes, parseCellKey } from '@/lib/dates';
import type { ConsensusMatch, EventDTO } from '@/lib/types';

interface ConfirmSliceModalProps {
  event: EventDTO;
  candidate: ConsensusMatch;
  onClose: () => void;
  onPickKeys: (keys: string[]) => void;
}

export function ConfirmSliceModal({ event, candidate, onClose, onPickKeys }: ConfirmSliceModalProps) {
  const { lang, t } = useAppPreferences();
  const K = event.durationValue;
  const slices: { idx: number; label: string; keys: string[] }[] = [];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  for (let i = 0; i <= candidate.keys.length - K; i++) {
    const sliceKeys = candidate.keys.slice(i, i + K);
    const first = parseCellKey(event.mode, sliceKeys[0]);
    const last = parseCellKey(event.mode, sliceKeys[sliceKeys.length - 1]);
    const label =
      event.mode === 'dateOnly'
        ? formatDateSpan(first.dateStr, last.dateStr, lang, true)
        : `${formatDateWithDay(first.dateStr, lang)} · ${formatMinutes(first.minute ?? 0)}–${formatMinutes(
            (last.minute ?? 0) + 30
          )}`;
    slices.push({ idx: i, label, keys: sliceKeys });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-slice-title"
        padding="md"
        className="w-full max-w-sm space-y-3 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id="confirm-slice-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t('chooseSliceTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancelBtn')}
            className="tap -mr-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1d2634] dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          {t('chooseSliceDesc', { title: candidate.title })}
        </p>

        <div className="space-y-2 max-h-64 overflow-y-auto pr-1 text-xs sm:text-sm">
          {slices.map((s) => (
            <button
              key={s.idx}
              type="button"
              onClick={() => onPickKeys(s.keys)}
              className="tap w-full text-left px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:border-brand-600 hover:bg-brand-50/50 font-medium text-slate-900 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
            >
              {s.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onPickKeys(candidate.keys)}
            className="tap w-full text-left px-3.5 py-2.5 rounded-lg border border-brand-600 bg-brand-50 text-brand-800 hover:bg-brand-100/70 font-semibold dark:border-teal-600 dark:bg-teal-950/40 dark:text-teal-300 dark:hover:bg-teal-950/60 transition-colors cursor-pointer"
          >
            {t('lockFullStretch', { title: candidate.title })}
          </button>
        </div>
      </Card>
    </div>
  );
}
