'use client';

import { useState } from 'react';
import { DatePicker, DateTimePicker } from '@/components/DatePicker';
import { validateEventDatesAndDuration } from '@/lib/consensus';
import { diffDays, formatMinutes } from '@/lib/dates';
import type { DurationMode, EventDTO, Lang } from '@/lib/types';

interface EditEventModalProps {
  event: EventDTO;
  hostToken: string | null;
  lang: Lang;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onClose: () => void;
  onSave: (patch: {
    title: string;
    location: string;
    description: string;
    searchStart: string;
    searchEnd: string;
    dayStartMin: number;
    dayEndMin: number;
    durationMode: DurationMode;
    durationValue: number;
    deadline: string | null;
  }) => Promise<void>;
  onCopyHostLink: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function EditEventModal({
  event,
  hostToken,
  lang,
  t,
  onClose,
  onSave,
  onCopyHostLink,
  onToast,
}: EditEventModalProps) {
  const [title, setTitle] = useState(event.title);
  const [location, setLocation] = useState(event.location);
  const [description, setDescription] = useState(event.description);
  const [searchStart, setSearchStart] = useState(event.searchStart);
  const [searchEnd, setSearchEnd] = useState(event.searchEnd);
  const [dayStartMin, setDayStartMin] = useState(event.dayStartMin);
  const [dayEndMin, setDayEndMin] = useState(event.dayEndMin);
  const [durationMode, setDurationMode] = useState<DurationMode>(event.durationMode);
  const [durationValue, setDurationValue] = useState(event.durationValue);
  const [deadline, setDeadline] = useState(event.deadline || '');
  const [saving, setSaving] = useState(false);

  const maxDays = Math.max(1, diffDays(searchStart, searchEnd) + 1);
  const maxSlots = Math.max(1, Math.floor((dayEndMin - dayStartMin) / 30));

  const handleSearchStartChange = (val: string) => {
    setSearchStart(val);
    if (val && deadline && deadline.slice(0, 10) > val) {
      setDeadline(`${val}T23:59`);
    }
    if (event.mode === 'dateOnly' && val && searchEnd >= val) {
      const span = Math.max(1, diffDays(val, searchEnd) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const handleSearchEndChange = (val: string) => {
    setSearchEnd(val);
    if (event.mode === 'dateOnly' && searchStart && val >= searchStart) {
      const span = Math.max(1, diffDays(searchStart, val) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const timeOptions = (start: number, end: number) => {
    const out: number[] = [];
    for (let m = start; m <= end; m += 30) out.push(m);
    return out;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateEventDatesAndDuration({
      mode: event.mode,
      searchStart,
      searchEnd,
      dayStartMin,
      dayEndMin,
      durationMode,
      durationValue,
      deadline: deadline.trim() || null,
    });

    if (!validation.ok) {
      if (validation.code === 'INVALID_DATE_RANGE') onToast(t('toastSearchEndInvalid'), 'warning');
      else if (validation.code === 'DATE_SPAN_TOO_LONG')
        onToast(t('toastDateSpanTooLong', { max: validation.maxDays || 60 }), 'warning');
      else if (validation.code === 'INVALID_DEADLINE') onToast(t('toastDeadlineInvalid'), 'warning');
      else if (validation.code === 'INVALID_DAILY_WINDOW') onToast(t('toastDailyEndInvalid'), 'warning');
      else if (validation.code === 'DURATION_EXCEEDS_RANGE')
        onToast(t('toastDurationExceedsRange', { max: validation.maxDays || maxDays }), 'warning');
      else if (validation.code === 'SLOT_DURATION_EXCEEDS_RANGE')
        onToast(t('toastSlotDurationExceedsRange'), 'warning');
      return;
    }

    setSaving(true);
    await onSave({
      title: title.trim(),
      location: location.trim(),
      description: description.trim(),
      searchStart,
      searchEnd,
      dayStartMin,
      dayEndMin,
      durationMode,
      durationValue: event.mode === 'dateOnly' ? Math.min(durationValue, maxDays) : durationValue,
      deadline: deadline.trim() || null,
    });
    setSaving(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'color-mix(in srgb, var(--background) 70%, transparent)' }}
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--card)] border border-[var(--border)] p-4 space-y-3 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">{t('editModalTitle')}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] text-base leading-none cursor-pointer"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-[var(--foreground)]">{t('eventNameLabel')}</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-1.5 text-xs"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-medium text-[var(--foreground)]">{t('locationFieldLabel')}</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-1.5 text-xs"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-medium text-[var(--foreground)]">{t('descriptionFieldLabel')}</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-1.5 text-xs"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <span className="block font-medium text-[var(--foreground)]">{t('searchStartLabel')}</span>
              <DatePicker
                value={searchStart}
                onChange={handleSearchStartChange}
                lang={lang}
                ariaLabel={t('searchStartLabel')}
              />
            </div>
            <div className="space-y-1">
              <span className="block font-medium text-[var(--foreground)]">{t('searchEndLabel')}</span>
              <DatePicker
                value={searchEnd}
                min={searchStart}
                onChange={handleSearchEndChange}
                lang={lang}
                ariaLabel={t('searchEndLabel')}
              />
            </div>
          </div>

          {event.mode === 'timeSlot' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="font-medium text-[var(--foreground)]">{t('dailyStartLabel')}</span>
                <select
                  value={dayStartMin}
                  onChange={(e) => setDayStartMin(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2.5 py-1.5 text-xs"
                >
                  {timeOptions(420, 1200).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-[var(--foreground)]">{t('dailyEndLabel')}</span>
                <select
                  value={dayEndMin}
                  onChange={(e) => setDayEndMin(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2.5 py-1.5 text-xs"
                >
                  {timeOptions(480, 1410).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="font-medium text-[var(--foreground)]">{t('durationModeLabel')}</span>
              <select
                value={durationMode}
                onChange={(e) => setDurationMode(e.target.value === 'flexible' ? 'flexible' : 'fixed')}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2.5 py-1.5 text-xs"
              >
                <option value="fixed">{t('targetDurationOption')}</option>
                <option value="flexible">{t('flexibleOption')}</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--foreground)]">
                {event.mode === 'dateOnly' ? t('targetDaysLabel') : t('targetDurationLabel')}{' '}
                {event.mode === 'dateOnly' && (
                  <span className="text-[var(--muted-foreground)] font-normal">{t('maxDaysHint', { n: maxDays })}</span>
                )}
              </span>
              {event.mode === 'dateOnly' ? (
                <input
                  type="number"
                  min={1}
                  max={maxDays}
                  value={Math.min(durationValue, maxDays)}
                  onChange={(e) => setDurationValue(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-3 py-1.5 text-xs"
                />
              ) : (
                <select
                  value={Math.min(durationValue, maxSlots)}
                  onChange={(e) => setDurationValue(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2.5 py-1.5 text-xs"
                >
                  {[1, 2, 3, 4, 5, 6, 8, 10, 12]
                    .filter((s) => s <= maxSlots)
                    .map((slots) => (
                      <option key={slots} value={slots}>
                        {t('hoursOption', { n: (slots * 0.5).toFixed(1).replace(/\.0$/, '') })}
                      </option>
                    ))}
                </select>
              )}
            </label>
          </div>

          <div className="space-y-1">
            <span className="block font-medium text-[var(--foreground)]">{t('deadlineFieldLabel')}</span>
            <DateTimePicker
              value={deadline}
              max={`${searchStart}T23:59`}
              onChange={setDeadline}
              lang={lang}
              ariaLabel={t('deadlineFieldLabel')}
            />
          </div>

          {hostToken && (
            <div className="rounded-lg border border-[var(--card-border)] bg-[var(--content)] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--muted-foreground)]">{t('hostLinkHint')}</span>
              </div>
              <button
                type="button"
                onClick={onCopyHostLink}
                className="w-full py-1.5 rounded border border-[var(--border)] bg-[var(--card)] hover-soft-blue text-xs font-medium text-[var(--foreground)] transition-colors cursor-pointer"
              >
                {t('copyHostLinkBtn')}
              </button>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--card-border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] hover-soft-blue text-[var(--muted-foreground)] transition-colors cursor-pointer"
            >
              {t('cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-medium cursor-pointer disabled:opacity-60"
            >
              {t('saveChangesBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
