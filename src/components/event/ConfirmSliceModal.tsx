'use client';

import { formatDateSpan, formatDateWithDay, formatMinutes, parseCellKey } from '@/lib/dates';
import type { ConsensusMatch, EventDTO, Lang } from '@/lib/types';

interface ConfirmSliceModalProps {
  event: EventDTO;
  candidate: ConsensusMatch;
  lang: Lang;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onClose: () => void;
  onPickKeys: (keys: string[]) => void;
}

export function ConfirmSliceModal({ event, candidate, lang, t, onClose, onPickKeys }: ConfirmSliceModalProps) {
  const K = event.durationValue;
  const slices: { idx: number; label: string; keys: string[] }[] = [];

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'color-mix(in srgb, var(--background) 70%, transparent)' }}
    >
      <div className="w-full max-w-sm rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">{t('chooseSliceTitle')}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] text-base leading-none cursor-pointer"
          >
            ×
          </button>
        </div>

        <p className="text-xs text-[var(--muted-foreground)]">{t('chooseSliceDesc', { title: candidate.title })}</p>

        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1 text-xs">
          {slices.map((s) => (
            <button
              key={s.idx}
              type="button"
              onClick={() => onPickKeys(s.keys)}
              className="w-full text-left px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--content)] hover-soft-blue font-medium text-[var(--foreground)] transition-colors cursor-pointer"
            >
              {s.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onPickKeys(candidate.keys)}
            className="w-full text-left px-3 py-2 rounded-lg border border-[var(--primary)] text-[var(--primary)] font-medium hover-soft-blue transition-colors cursor-pointer"
            style={{ background: 'color-mix(in srgb, var(--primary) 10%, var(--card))' }}
          >
            {t('lockFullStretch', { title: candidate.title })}
          </button>
        </div>
      </div>
    </div>
  );
}
