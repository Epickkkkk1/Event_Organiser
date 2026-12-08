'use client';

import { useEffect, useState } from 'react';
import { ColorPicker } from '@/components/ColorPicker';
import { DatePicker } from '@/components/DatePicker';
import { summarizeManualRanges, summarizeRuleExceptions } from '@/lib/consensus';
import { expandSlotsRange, formatMinutes, getDateRangeArray, getDayNames } from '@/lib/dates';
import type { EventDTO, Lang, ParticipantDTO, RecurringRule, SavedRoutine } from '@/lib/types';

interface MyScheduleTabProps {
  event: EventDTO;
  activeUser: ParticipantDTO | null;
  lang: Lang;
  savedRoutines: SavedRoutine[];
  t: (key: string, vars?: Record<string, string | number>) => string;
  onOpenJoinModal: () => void;
  onUpdateProfile: (name: string, color: string) => void;
  onConfirmAvailability: () => void;
  onMarkAllFree: () => void;
  onUpdateSchedule: (nextManualBusy: string[], nextRules: RecurringRule[]) => void;
  onSaveBrowserRoutine: (rules: RecurringRule[]) => void;
  onApplyBrowserRoutine: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
}

export function MyScheduleTab({
  event,
  activeUser,
  lang,
  savedRoutines,
  t,
  onOpenJoinModal,
  onUpdateProfile,
  onConfirmAvailability,
  onMarkAllFree,
  onUpdateSchedule,
  onSaveBrowserRoutine,
  onApplyBrowserRoutine,
  onToast,
}: MyScheduleTabProps) {
  const [editName, setEditName] = useState(activeUser?.name || '');
  const [editColor, setEditColor] = useState(activeUser?.color || '');

  const [manualStartDate, setManualStartDate] = useState(event.searchStart);
  const [manualEndDate, setManualEndDate] = useState(event.searchStart);
  const [manualSlotDate, setManualSlotDate] = useState(event.searchStart);
  const [manualStartMin, setManualStartMin] = useState(event.dayStartMin);
  const [manualEndMin, setManualEndMin] = useState(Math.min(event.dayEndMin, event.dayStartMin + 120));

  const [ruleLabel, setRuleLabel] = useState('');
  const [ruleDays, setRuleDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [ruleStartMin, setRuleStartMin] = useState(event.dayStartMin);
  const [ruleEndMin, setRuleEndMin] = useState(Math.min(event.dayEndMin, 1080));
  const [rulePrivate, setRulePrivate] = useState(true);

  useEffect(() => {
    if (activeUser) {
      setEditName(activeUser.name);
      setEditColor(activeUser.color);
    }
  }, [activeUser?.id, activeUser?.name, activeUser?.color]);

  useEffect(() => {
    setManualStartDate(event.searchStart);
    setManualEndDate(event.searchStart);
    setManualSlotDate(event.searchStart);
    setManualStartMin(event.dayStartMin);
    setManualEndMin(Math.min(event.dayEndMin, event.dayStartMin + 120));
    setRuleStartMin(event.dayStartMin);
    setRuleEndMin(Math.min(event.dayEndMin, 1080));
  }, [event.id, event.searchStart, event.dayStartMin, event.dayEndMin]);

  if (!activeUser) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--content)] p-4 space-y-3 text-xs">
        <p className="text-[var(--muted-foreground)] leading-relaxed">{t('joinBannerGuest')}</p>
        <button
          type="button"
          onClick={onOpenJoinModal}
          className="w-full py-2 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] font-medium hover:opacity-90 cursor-pointer"
        >
          {t('joinBannerBtn')}
        </button>
      </div>
    );
  }

  const dayNames = getDayNames(lang);
  const manualRanges = summarizeManualRanges(event.mode, activeUser.manualBusy, lang);
  const isPending = activeUser.status === 'pending';

  const timeOptions = (start: number, end: number) => {
    const out: number[] = [];
    for (let m = start; m <= end; m += 30) out.push(m);
    return out;
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) return;
    onUpdateProfile(trimmed, editColor);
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

    const newRule: RecurringRule = {
      id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: ruleLabel.trim(),
      days: [...ruleDays].sort(),
      startMin: sMin,
      endMin: eMin,
      isPublicLabel: !rulePrivate,
      enabled: true,
      exceptions: [],
    };
    onUpdateSchedule(activeUser.manualBusy, [...activeUser.recurringRules, newRule]);
    setRuleLabel('');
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
        <div
          className="rounded-lg border border-[var(--warning)] p-3 space-y-2"
          style={{ background: 'color-mix(in srgb, var(--warning) 10%, var(--card))' }}
        >
          <div className="text-xs font-semibold text-[var(--foreground)]">{t('pendingBannerTitle')}</div>
          <p className="text-xs text-[var(--muted-foreground)]">{t('pendingBannerDesc')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onConfirmAvailability}
              className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-medium hover:opacity-90 cursor-pointer"
            >
              {t('confirmAvailabilityBtn')}
            </button>
            <button
              type="button"
              onClick={onMarkAllFree}
              className="px-3 py-1.5 rounded-lg border border-[var(--success)] text-[var(--success)] bg-[var(--card)] hover-soft-blue text-xs font-medium transition-colors cursor-pointer"
            >
              {t('imAllFreeBtn')}
            </button>
          </div>
        </div>
      ) : (
        <div
          className="rounded-lg border border-[var(--success)] p-2.5 flex items-center justify-between gap-2"
          style={{ background: 'color-mix(in srgb, var(--success) 10%, var(--card))' }}
        >
          <div className="text-xs">
            <span className="font-semibold text-[var(--success)]">{t('countedInConsensus')}</span>
            <span className="text-[var(--muted-foreground)] ml-1">({activeUser.name})</span>
          </div>
          <button
            type="button"
            onClick={onMarkAllFree}
            className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--card)] hover-soft-blue text-xs font-medium text-[var(--foreground)] transition-colors cursor-pointer"
          >
            {t('markAllFreeBtn')}
          </button>
        </div>
      )}

      <form
        onSubmit={handleSaveProfile}
        className="rounded-lg border border-[var(--card-border)] bg-[var(--content)] p-2.5 space-y-2 text-xs"
      >
        <div className="font-medium text-[var(--foreground)]">{t('profileInlineLabel')}</div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
            className="flex-1 min-w-0 rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] px-2 py-1 text-xs"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--card)] hover-soft-blue text-xs font-medium text-[var(--foreground)] transition-colors cursor-pointer"
          >
            {t('updateProfileBtn')}
          </button>
        </div>
        <ColorPicker value={editColor} onChange={setEditColor} size="sm" />
      </form>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--foreground)]">{t('oneOffTitle')}</span>
          <span className="text-[var(--muted-foreground)]">{manualRanges.length}</span>
        </div>

        {manualRanges.length === 0 ? (
          <div className="text-xs text-[var(--muted-foreground)]">{t('noOneOffMsg')}</div>
        ) : (
          <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
            {manualRanges.map((mr) => (
              <div
                key={mr.label}
                className="flex items-center justify-between gap-2 rounded bg-[var(--content)] border border-[var(--card-border)] px-2.5 py-1.5 text-xs"
              >
                <span className="text-[var(--foreground)] truncate">{mr.label}</span>
                <button
                  type="button"
                  onClick={() => handleDeleteManualRange(mr.keys)}
                  className="text-[var(--muted-foreground)] hover:text-[var(--error)] font-bold px-1 shrink-0 cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {event.mode === 'dateOnly' ? (
          <form onSubmit={handleAddManual} className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[var(--card-border)] text-xs">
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
            <button
              type="submit"
              className="col-span-2 py-1.5 rounded bg-[var(--secondary)] hover-soft-blue border border-[var(--border)] text-[var(--secondary-foreground)] font-medium transition-colors cursor-pointer"
            >
              {t('addBusyDateBtn')}
            </button>
          </form>
        ) : (
          <form onSubmit={handleAddManual} className="space-y-1.5 pt-2 border-t border-[var(--card-border)] text-xs">
            <DatePicker
              value={manualSlotDate}
              min={event.searchStart}
              max={event.searchEnd}
              onChange={setManualSlotDate}
              lang={lang}
              compact
            />
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={manualStartMin}
                onChange={(e) => setManualStartMin(Number(e.target.value))}
                className="rounded border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2 py-1 text-xs"
              >
                {timeOptions(event.dayStartMin, event.dayEndMin - 30).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
              <select
                value={manualEndMin}
                onChange={(e) => setManualEndMin(Number(e.target.value))}
                className="rounded border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2 py-1 text-xs"
              >
                {timeOptions(event.dayStartMin + 30, event.dayEndMin).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="w-full py-1.5 rounded bg-[var(--secondary)] hover-soft-blue border border-[var(--border)] text-[var(--secondary-foreground)] font-medium transition-colors cursor-pointer"
            >
              {t('addBusyTimeBtn')}
            </button>
          </form>
        )}
      </div>

      <div className="space-y-2 pt-3 border-t border-[var(--card-border)]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--foreground)]">{t('recurringRulesTitle')}</span>
          <span className="text-[var(--muted-foreground)]">{activeUser.recurringRules.length}</span>
        </div>

        {activeUser.recurringRules.length === 0 ? (
          <div className="text-xs text-[var(--muted-foreground)]">{t('noRulesMsg')}</div>
        ) : (
          <div className="space-y-2">
            {activeUser.recurringRules.map((r) => {
              const exItems = summarizeRuleExceptions(event.mode, r, lang);
              const daysText = r.days.map((d) => dayNames[d]).join(', ');
              const timeText =
                event.mode === 'timeSlot' ? ` · ${formatMinutes(r.startMin)}–${formatMinutes(r.endMin)}` : '';

              return (
                <div
                  key={r.id}
                  className="rounded-lg bg-[var(--content)] border border-[var(--card-border)] p-2.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={(e) => toggleRuleEnabled(r.id, e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[var(--primary)] cursor-pointer shrink-0"
                      />
                      <div className={`min-w-0 ${r.enabled ? '' : 'opacity-50 line-through'}`}>
                        <div className="font-semibold text-[var(--foreground)] truncate">
                          {r.label || t('untitledRecurring')}
                        </div>
                        <div className="text-[var(--muted-foreground)]">
                          {daysText}
                          {timeText}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleRulePrivacy(r.id)}
                        className={`px-2 py-0.5 rounded border text-xs hover-soft-blue transition-colors cursor-pointer ${
                          r.isPublicLabel
                            ? 'border-[var(--primary)] text-[var(--primary)]'
                            : 'border-[var(--border)] text-[var(--muted-foreground)]'
                        }`}
                      >
                        {r.isPublicLabel ? t('publicLabelBtn') : t('privateLabelBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRule(r.id)}
                        title={t('deleteRuleTitle')}
                        className="px-1.5 py-0.5 text-[var(--muted-foreground)] hover:text-[var(--error)] font-bold cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  {exItems.length > 0 && r.enabled && (
                    <div className="pt-1 border-t border-[var(--card-border)] flex flex-wrap items-center gap-1">
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {t('exceptionsCount', { n: exItems.length })}
                      </span>
                      {exItems.map((ex) => (
                        <button
                          key={ex.dateStr}
                          type="button"
                          onClick={() => restoreException(r.id, ex.keys)}
                          title={t('clickToRestore')}
                          className="px-1.5 py-0.5 rounded border border-[var(--success)] text-[var(--success)] text-xs hover:opacity-80 cursor-pointer"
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
          className="rounded-lg border border-[var(--card-border)] bg-[var(--content)] p-2.5 space-y-2 text-xs"
        >
          <div className="font-medium text-[var(--foreground)]">{t('addRuleTitle')}</div>
          <input
            type="text"
            value={ruleLabel}
            onChange={(e) => setRuleLabel(e.target.value)}
            placeholder={t('ruleLabelPlaceholder')}
            className="w-full rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] px-2 py-1 text-xs"
          />
          <div className="flex flex-wrap gap-1">
            {dayNames.map((d, idx) => {
              const checked = ruleDays.includes(idx);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() =>
                    setRuleDays((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]))
                  }
                  className={`px-2 py-0.5 rounded border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
                      : 'bg-[var(--background)] text-[var(--muted-foreground)] border-[var(--border)] hover-soft-blue'
                  }`}
                >
                  {d}
                </button>
              );
            })}
          </div>

          {event.mode === 'timeSlot' && (
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={ruleStartMin}
                onChange={(e) => setRuleStartMin(Number(e.target.value))}
                className="rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] px-2 py-1 text-xs"
              >
                {timeOptions(event.dayStartMin, event.dayEndMin - 30).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
              <select
                value={ruleEndMin}
                onChange={(e) => setRuleEndMin(Number(e.target.value))}
                className="rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] px-2 py-1 text-xs"
              >
                {timeOptions(event.dayStartMin + 30, event.dayEndMin).map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes(m)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)] cursor-pointer">
            <input
              type="checkbox"
              checked={rulePrivate}
              onChange={(e) => setRulePrivate(e.target.checked)}
              className="accent-[var(--primary)]"
            />
            <span>{t('keepLabelPrivate')}</span>
          </label>

          <button
            type="submit"
            className="w-full py-1.5 rounded bg-[var(--primary)] text-[var(--primary-foreground)] font-medium hover:opacity-90 cursor-pointer"
          >
            {t('saveRuleBtn')}
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => onSaveBrowserRoutine(activeUser.recurringRules)}
            className="flex-1 px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--content)] hover-soft-blue text-xs text-[var(--foreground)] transition-colors cursor-pointer"
          >
            {t('saveRoutineBtn')}
          </button>
          <button
            type="button"
            disabled={savedRoutines.length === 0}
            onClick={onApplyBrowserRoutine}
            className="flex-1 px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--content)] hover-soft-blue disabled:opacity-45 text-xs text-[var(--foreground)] transition-colors cursor-pointer"
          >
            {t('applyRoutineBtn')}
            {savedRoutines.length > 0 ? ` (${savedRoutines.length})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
