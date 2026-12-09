'use client';

import { Download, Upload, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { DatePicker } from '@/components/DatePicker';
import { Alert, Button, cx } from '@/components/ui';
import { summarizeManualRanges, summarizeRuleExceptions } from '@/lib/consensus';
import { SLOT_STEP_MIN, expandSlotsRange, formatDateSpan, formatMinutes, getDateRangeArray, getDayNames } from '@/lib/dates';
import type { EventDTO, ParticipantDTO, RecurringRule } from '@/lib/types';

interface MyScheduleTabProps {
  event: EventDTO;
  activeUser: ParticipantDTO | null;
  onOpenJoinModal: () => void;
  onUpdateProfile: (name: string) => void;
  onConfirmAvailability: () => void;
  onMarkAllFree: () => void;
  onUpdateSchedule: (nextManualBusy: string[], nextRules: RecurringRule[]) => void;
  onImportSavedRoutines: () => Promise<void>;
  onSaveToMyRoutines: (rules: RecurringRule[], options?: { silent?: boolean }) => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
}

const INPUT_CLASS =
  'w-full min-h-[40px] sm:min-h-[36px] rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-2.5 py-1.5 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-100 dark:placeholder:text-slate-500';

export function MyScheduleTab({
  event,
  activeUser,
  onOpenJoinModal,
  onUpdateProfile,
  onConfirmAvailability,
  onMarkAllFree,
  onUpdateSchedule,
  onImportSavedRoutines,
  onSaveToMyRoutines,
  onToast,
}: MyScheduleTabProps) {
  const { lang, t } = useAppPreferences();
  const [editName, setEditName] = useState(activeUser?.name || '');
  const [importingRoutines, setImportingRoutines] = useState(false);
  const [savingRoutines, setSavingRoutines] = useState(false);

  const [manualStartDate, setManualStartDate] = useState(event.searchStart);
  const [manualEndDate, setManualEndDate] = useState(event.searchStart);
  const [manualSlotDate, setManualSlotDate] = useState(event.searchStart);
  const [manualStartMin, setManualStartMin] = useState(event.dayStartMin);
  const [manualEndMin, setManualEndMin] = useState(Math.min(event.dayEndMin, event.dayStartMin + 120));

  const [ruleLabel, setRuleLabel] = useState('');
  const [ruleDays, setRuleDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [ruleStartMin, setRuleStartMin] = useState(event.dayStartMin);
  const [ruleEndMin, setRuleEndMin] = useState(
    Math.min(event.dayEndMin, Math.max(event.dayStartMin + SLOT_STEP_MIN, 1080))
  );
  const [ruleStartDate, setRuleStartDate] = useState('');
  const [ruleEndDate, setRuleEndDate] = useState('');
  const [rulePrivate, setRulePrivate] = useState(true);

  useEffect(() => {
    if (activeUser) {
      setEditName(activeUser.name);
    }
  }, [activeUser?.id, activeUser?.name]);

  useEffect(() => {
    setManualStartDate(event.searchStart);
    setManualEndDate(event.searchStart);
    setManualSlotDate(event.searchStart);
    setManualStartMin(event.dayStartMin);
    setManualEndMin(Math.min(event.dayEndMin, event.dayStartMin + 120));
    setRuleStartMin(event.dayStartMin);
    setRuleEndMin(Math.min(event.dayEndMin, Math.max(event.dayStartMin + SLOT_STEP_MIN, 1080)));
  }, [event.id, event.searchStart, event.dayStartMin, event.dayEndMin]);

  if (!activeUser) {
    return (
      <div className="space-y-3">
        <Alert kind="info">{t('joinBannerGuest')}</Alert>
        <Button variant="primary" block onClick={onOpenJoinModal}>
          {t('joinBannerBtn')}
        </Button>
      </div>
    );
  }

  const dayNames = getDayNames(lang);
  const manualRanges = summarizeManualRanges(event.mode, activeUser.manualBusy, lang);
  const isPending = activeUser.status === 'pending';

  const timeOptions = (start: number, end: number, step = SLOT_STEP_MIN) => {
    const out: number[] = [];
    for (let m = start; m <= end; m += step) out.push(m);
    return out;
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) return;
    onUpdateProfile(trimmed);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    const set = new Set(activeUser.manualBusy);
    if (event.mode === 'dateOnly') {
      const s = manualStartDate <= manualEndDate ? manualStartDate : manualEndDate;
      const end = manualStartDate <= manualEndDate ? manualEndDate : manualStartDate;
      for (const d of getDateRangeArray(s, end)) set.add(d);
    } else {
      if (manualEndMin <= manualStartMin) {
        onToast(t('toastEndAfterStart'), 'warning');
        return;
      }
      for (const k of expandSlotsRange(manualSlotDate, manualStartMin, manualEndMin)) set.add(k);
    }
    onUpdateSchedule([...set], activeUser.recurringRules);
  };

  const handleDeleteManualRange = (keys: string[]) => {
    const removeSet = new Set(keys);
    onUpdateSchedule(
      activeUser.manualBusy.filter((k) => !removeSet.has(k)),
      activeUser.recurringRules
    );
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (ruleDays.length === 0) {
      onToast(t('toastSelectWeekday'), 'warning');
      return;
    }
    const sMin = event.mode === 'timeSlot' ? ruleStartMin : event.dayStartMin;
    const eMin = event.mode === 'timeSlot' ? ruleEndMin : event.dayEndMin;
    if (event.mode === 'timeSlot' && eMin <= sMin) {
      onToast(t('toastEndAfterStart'), 'warning');
      return;
    }
    if (ruleStartDate && ruleEndDate && ruleEndDate < ruleStartDate) {
      onToast(t('toastRoutineDateRangeInvalid'), 'warning');
      return;
    }

    const newRule: RecurringRule = {
      id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: ruleLabel.trim(),
      days: [...ruleDays].sort(),
      startMin: sMin,
      endMin: eMin,
      isPublicLabel: !rulePrivate,
      enabled: true,
      exceptions: [],
      startDate: ruleStartDate || null,
      endDate: ruleEndDate || null,
    };
    onUpdateSchedule(activeUser.manualBusy, [...activeUser.recurringRules, newRule]);
    void onSaveToMyRoutines([newRule], { silent: true });
    setRuleLabel('');
    setRuleStartDate('');
    setRuleEndDate('');
    onToast(t('toastAddedRule'), 'success');
  };

  const toggleRuleEnabled = (ruleId: string, enabled: boolean) => {
    const nextRules = activeUser.recurringRules.map((r) => (r.id === ruleId ? { ...r, enabled } : r));
    onUpdateSchedule(activeUser.manualBusy, nextRules);
  };

  const toggleRulePrivacy = (ruleId: string) => {
    const nextRules = activeUser.recurringRules.map((r) =>
      r.id === ruleId ? { ...r, isPublicLabel: !r.isPublicLabel } : r
    );
    onUpdateSchedule(activeUser.manualBusy, nextRules);
  };

  const deleteRule = (ruleId: string) => {
    onUpdateSchedule(
      activeUser.manualBusy,
      activeUser.recurringRules.filter((r) => r.id !== ruleId)
    );
  };

  const restoreException = (ruleId: string, keys: string[]) => {
    const restoreSet = new Set(keys);
    const nextRules = activeUser.recurringRules.map((r) =>
      r.id === ruleId ? { ...r, exceptions: r.exceptions.filter((k) => !restoreSet.has(k)) } : r
    );
    onUpdateSchedule(activeUser.manualBusy, nextRules);
  };

  return (
    <div className="space-y-4">
      {isPending ? (
        <Alert kind="warning" title={t('pendingBannerTitle')}>
          <div className="space-y-2.5">
            <p className="text-xs">{t('pendingBannerDesc')}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" onClick={onConfirmAvailability} className="flex-1">
                {t('confirmAvailabilityBtn')}
              </Button>
              <Button variant="secondary" size="sm" onClick={onMarkAllFree}>
                {t('imAllFreeBtn')}
              </Button>
            </div>
          </div>
        </Alert>
      ) : (
        <Alert
          kind="success"
          action={
            <Button variant="secondary" size="sm" onClick={onMarkAllFree}>
              {t('markAllFreeBtn')}
            </Button>
          }
        >
          <span className="font-semibold">{t('countedInConsensus')}</span>{' '}
          <span className="opacity-80">({activeUser.name})</span>
        </Alert>
      )}

      <form
        onSubmit={handleSaveProfile}
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 text-xs dark:border-[#242e3d] dark:bg-[#131922]"
      >
        <div className="font-semibold text-slate-900 dark:text-slate-100">{t('profileInlineLabel')}</div>
        <div className="flex gap-2">
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
            className={cx(INPUT_CLASS, 'flex-1 min-w-0')}
          />
          <Button type="submit" variant="secondary" size="sm" className="min-h-[40px] sm:min-h-[36px]">
            {t('updateProfileBtn')}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full border border-black/15 dark:border-white/20 shrink-0"
              style={{ backgroundColor: activeUser.color }}
            />
            <span>{t('accountColorLabel')}</span>
          </span>
          <Link
            href="/account"
            className="font-medium text-brand-700 hover:underline dark:text-teal-400"
          >
            {t('changeColorInAccount')}
          </Link>
        </div>
      </form>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">{t('oneOffTitle')}</span>
          <span className="text-slate-500 dark:text-slate-400">{manualRanges.length}</span>
        </div>

        {manualRanges.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('noOneOffMsg')}</div>
        ) : (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {manualRanges.map((mr) => (
              <div
                key={mr.label}
                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-xs dark:bg-[#131922] dark:border-[#242e3d]"
              >
                <span className="text-slate-900 dark:text-slate-100 truncate">{mr.label}</span>
                <button
                  type="button"
                  onClick={() => handleDeleteManualRange(mr.keys)}
                  aria-label={t('deleteBtn')}
                  className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 shrink-0 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        {event.mode === 'dateOnly' ? (
          <form onSubmit={handleAddManual} className="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-200 dark:border-[#242e3d] text-xs">
            <DatePicker
              value={manualStartDate}
              min={event.searchStart}
              max={event.searchEnd}
              onChange={setManualStartDate}
              lang={lang}
              compact
            />
            <DatePicker
              value={manualEndDate}
              min={event.searchStart}
              max={event.searchEnd}
              onChange={setManualEndDate}
              lang={lang}
              compact
            />
            <Button type="submit" variant="secondary" size="sm" block className="col-span-2 min-h-[40px] sm:min-h-[36px]">
              {t('addBusyDateBtn')}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleAddManual} className="space-y-2 pt-2.5 border-t border-slate-200 dark:border-[#242e3d] text-xs">
            <DatePicker
              value={manualSlotDate}
              min={event.searchStart}
              max={event.searchEnd}
              onChange={setManualSlotDate}
              lang={lang}
              compact
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={manualStartMin}
                onChange={(e) => setManualStartMin(Number(e.target.value))}
                className={INPUT_CLASS}
              >
                {timeOptions(event.dayStartMin, event.dayEndMin - SLOT_STEP_MIN).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
              <select
                value={manualEndMin}
                onChange={(e) => setManualEndMin(Number(e.target.value))}
                className={INPUT_CLASS}
              >
                {timeOptions(event.dayStartMin + SLOT_STEP_MIN, event.dayEndMin).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" variant="secondary" size="sm" block className="min-h-[40px] sm:min-h-[36px]">
              {t('addBusyTimeBtn')}
            </Button>
          </form>
        )}
      </div>

      <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-[#242e3d]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">{t('recurringRulesTitle')}</span>
          <span className="text-slate-500 dark:text-slate-400">{activeUser.recurringRules.length}</span>
        </div>

        {activeUser.recurringRules.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400">{t('noRulesMsg')}</div>
        ) : (
          <div className="space-y-2">
            {activeUser.recurringRules.map((r) => {
              const exItems = summarizeRuleExceptions(event.mode, r, lang);
              const daysText = r.days.map((d) => dayNames[d]).join(', ');
              const timeText =
                event.mode === 'timeSlot' ? ` · ${formatMinutes(r.startMin)}–${formatMinutes(r.endMin)}` : '';
              const periodText =
                r.startDate && r.endDate
                  ? formatDateSpan(r.startDate, r.endDate, lang, true)
                  : r.startDate
                  ? t('routinePeriodFrom', {
                      date: formatDateSpan(r.startDate, r.startDate, lang, true),
                    })
                  : r.endDate
                  ? t('routinePeriodUntil', {
                      date: formatDateSpan(r.endDate, r.endDate, lang, true),
                    })
                  : '';

              return (
                <div
                  key={r.id}
                  className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-2 text-xs dark:bg-[#131922] dark:border-[#242e3d]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={(e) => toggleRuleEnabled(r.id, e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-brand-700 dark:accent-teal-500 cursor-pointer shrink-0"
                      />
                      <div className={cx('min-w-0', !r.enabled && 'opacity-50 line-through')}>
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {r.label || t('untitledRecurring')}
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">
                          {daysText}
                          {timeText}
                        </div>
                        {periodText ? (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {periodText}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleRulePrivacy(r.id)}
                        className={cx(
                          'min-h-[28px] px-2 py-0.5 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                          r.isPublicLabel
                            ? 'border-brand-600 bg-brand-50 text-brand-700 dark:border-teal-600 dark:bg-teal-950/50 dark:text-teal-300'
                            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-300 dark:hover:bg-[#1d2634]'
                        )}
                      >
                        {r.isPublicLabel ? t('publicLabelBtn') : t('privateLabelBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRule(r.id)}
                        title={t('deleteRuleTitle')}
                        aria-label={t('deleteRuleTitle')}
                        className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {exItems.length > 0 && r.enabled && (
                    <div className="pt-1.5 border-t border-slate-200 dark:border-[#242e3d] flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {t('exceptionsCount', { n: exItems.length })}
                      </span>
                      {exItems.map((ex) => (
                        <button
                          key={ex.dateStr}
                          type="button"
                          onClick={() => restoreException(r.id, ex.keys)}
                          title={t('clickToRestore')}
                          className="px-2 py-0.5 rounded-md border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-medium hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80 transition-colors cursor-pointer"
                        >
                          {ex.label} ×
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <form
          onSubmit={handleAddRule}
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 text-xs dark:border-[#242e3d] dark:bg-[#131922]"
        >
          <div className="font-semibold text-slate-900 dark:text-slate-100">{t('addRuleTitle')}</div>
          <input
            type="text"
            value={ruleLabel}
            onChange={(e) => setRuleLabel(e.target.value)}
            placeholder={t('ruleLabelPlaceholder')}
            className={INPUT_CLASS}
          />
          <div className="flex flex-wrap gap-1.5">
            {dayNames.map((d, idx) => {
              const checked = ruleDays.includes(idx);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() =>
                    setRuleDays((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]))
                  }
                  className={cx(
                    'min-h-[34px] min-w-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors',
                    checked
                      ? 'bg-brand-700 text-white border-brand-700 dark:bg-teal-600 dark:border-teal-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100 dark:bg-[#161d27] dark:text-slate-300 dark:border-[#2c384a] dark:hover:bg-[#1d2634]'
                  )}
                >
                  {d}
                </button>
              );
            })}
          </div>

          {event.mode === 'timeSlot' && (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={ruleStartMin}
                onChange={(e) => setRuleStartMin(Number(e.target.value))}
                className={INPUT_CLASS}
              >
                {timeOptions(event.dayStartMin, event.dayEndMin - SLOT_STEP_MIN).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
              <select
                value={ruleEndMin}
                onChange={(e) => setRuleEndMin(Number(e.target.value))}
                className={INPUT_CLASS}
              >
                {timeOptions(event.dayStartMin + SLOT_STEP_MIN, event.dayEndMin).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-400">
              <span>{t('routinePeriodLabel')}</span>
              {ruleStartDate || ruleEndDate ? (
                <button
                  type="button"
                  onClick={() => {
                    setRuleStartDate('');
                    setRuleEndDate('');
                  }}
                  className="text-brand-700 hover:underline dark:text-teal-400 cursor-pointer"
                >
                  {t('clearDateBtn')}
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <DatePicker
                value={ruleStartDate}
                onChange={(val) => {
                  setRuleStartDate(val);
                  if (val && ruleEndDate && ruleEndDate < val) {
                    setRuleEndDate(val);
                  }
                }}
                lang={lang}
                compact
                clearable
                placeholder={t('routineStartDateLabel')}
                ariaLabel={t('routineStartDateLabel')}
              />
              <DatePicker
                value={ruleEndDate}
                min={ruleStartDate || undefined}
                onChange={setRuleEndDate}
                lang={lang}
                compact
                clearable
                placeholder={t('routineEndDateLabel')}
                ariaLabel={t('routineEndDateLabel')}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={rulePrivate}
              onChange={(e) => setRulePrivate(e.target.checked)}
              className="w-4 h-4 accent-brand-700 dark:accent-teal-500"
            />
            <span>{t('keepLabelPrivate')}</span>
          </label>

          <Button type="submit" variant="primary" size="sm" block className="min-h-[40px] sm:min-h-[36px]">
            {t('saveRuleBtn')}
          </Button>
        </form>

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="secondary"
            size="sm"
            busy={importingRoutines}
            onClick={async () => {
              setImportingRoutines(true);
              await onImportSavedRoutines();
              setImportingRoutines(false);
            }}
            className="flex-1 min-h-[40px] sm:min-h-[36px]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('importSavedRoutinesBtn')}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            busy={savingRoutines}
            onClick={async () => {
              setSavingRoutines(true);
              await onSaveToMyRoutines(activeUser.recurringRules);
              setSavingRoutines(false);
            }}
            className="flex-1 min-h-[40px] sm:min-h-[36px]"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('saveToMyRoutinesBtn')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
