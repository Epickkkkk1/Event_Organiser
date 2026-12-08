'use client';

import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { DatePicker, DateTimePicker } from '@/components/DatePicker';
import { Button, Card } from '@/components/ui';
import { validateEventDatesAndDuration } from '@/lib/consensus';
import { diffDays, formatMinutes } from '@/lib/dates';
import type { DurationMode, EventDTO } from '@/lib/types';

interface EditEventModalProps {
  event: EventDTO;
  hostToken: string | null;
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

const INPUT_CLASS =
  'w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500';

export function EditEventModal({
  event,
  hostToken,
  onClose,
  onSave,
  onCopyHostLink,
  onToast,
}: EditEventModalProps) {
  const { lang, t } = useAppPreferences();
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-modal-title"
        padding="md"
        className="w-full max-w-md space-y-3.5 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id="edit-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t('editModalTitle')}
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

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('eventNameLabel')}</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('locationFieldLabel')}</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('descriptionFieldLabel')}</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <span className="block font-medium text-slate-800 dark:text-slate-200">{t('searchStartLabel')}</span>
              <DatePicker
                value={searchStart}
                onChange={handleSearchStartChange}
                lang={lang}
                ariaLabel={t('searchStartLabel')}
              />
            </div>
            <div className="space-y-1.5">
              <span className="block font-medium text-slate-800 dark:text-slate-200">{t('searchEndLabel')}</span>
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
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1.5">
                <span className="font-medium text-slate-800 dark:text-slate-200">{t('dailyStartLabel')}</span>
                <select
                  value={dayStartMin}
                  onChange={(e) => setDayStartMin(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  {timeOptions(420, 1200).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5">
                <span className="font-medium text-slate-800 dark:text-slate-200">{t('dailyEndLabel')}</span>
                <select
                  value={dayEndMin}
                  onChange={(e) => setDayEndMin(Number(e.target.value))}
                  className={INPUT_CLASS}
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

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1.5">
              <span className="font-medium text-slate-800 dark:text-slate-200">{t('durationModeLabel')}</span>
              <select
                value={durationMode}
                onChange={(e) => setDurationMode(e.target.value === 'flexible' ? 'flexible' : 'fixed')}
                className={INPUT_CLASS}
              >
                <option value="fixed">{t('targetDurationOption')}</option>
                <option value="flexible">{t('flexibleOption')}</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {event.mode === 'dateOnly' ? t('targetDaysLabel') : t('targetDurationLabel')}{' '}
                {event.mode === 'dateOnly' && (
                  <span className="text-slate-500 dark:text-slate-400 font-normal">
                    {t('maxDaysHint', { n: maxDays })}
                  </span>
                )}
              </span>
              {event.mode === 'dateOnly' ? (
                <input
                  type="number"
                  min={1}
                  max={maxDays}
                  value={Math.min(durationValue, maxDays)}
                  onChange={(e) => setDurationValue(Math.max(1, Number(e.target.value) || 1))}
                  className={INPUT_CLASS}
                />
              ) : (
                <select
                  value={Math.min(durationValue, maxSlots)}
                  onChange={(e) => setDurationValue(Number(e.target.value))}
                  className={INPUT_CLASS}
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

          <div className="space-y-1.5">
            <span className="block font-medium text-slate-800 dark:text-slate-200">{t('deadlineFieldLabel')}</span>
            <DateTimePicker
              value={deadline}
              max={`${searchStart}T23:59`}
              onChange={setDeadline}
              lang={lang}
              ariaLabel={t('deadlineFieldLabel')}
            />
          </div>

          {hostToken && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 dark:border-[#242e3d] dark:bg-[#131922]">
              <p className="text-xs text-slate-600 dark:text-slate-400">{t('hostLinkHint')}</p>
              <Button variant="secondary" size="sm" block onClick={onCopyHostLink}>
                {t('copyHostLinkBtn')}
              </Button>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#242e3d]">
            <Button variant="secondary" onClick={onClose}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" variant="primary" busy={saving}>
              {t('saveChangesBtn')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
