'use client';

import {
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { DatePicker } from '@/components/DatePicker';
import {
  Alert,
  Badge,
  Button,
  Card,
  Panel,
  Skeleton,
  cx,
} from '@/components/ui';
import { formatDateSpan, formatDateWithDay, formatMinutes, getDayNames, getTodayDateStr } from '@/lib/dates';
import type { UserRoutineDTO } from '@/lib/types';

const INPUT_CLASS =
  'min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-500';

const LABEL_CLASS =
  'block text-xs font-semibold text-slate-700 dark:text-slate-300';

const TIME_STEPS: number[] = Array.from({ length: 97 }, (_, i) => i * 15);

interface RoutineDraft {
  label: string;
  days: number[];
  startMin: number;
  endMin: number;
  isPublicLabel: boolean;
  enabled: boolean;
  exceptions: string[];
  startDate: string;
  endDate: string;
}

const DEFAULT_DRAFT: RoutineDraft = {
  label: '',
  days: [0, 1, 2, 3, 4],
  startMin: 540,
  endMin: 1080,
  isPublicLabel: true,
  enabled: true,
  exceptions: [],
  startDate: '',
  endDate: '',
};

type SyncStatus = 'idle' | 'saving' | 'saved' | 'error';

export function AccountRoutinesPanel({
  refreshKey = 0,
  onChanged,
}: {
  refreshKey?: number;
  onChanged?: () => void;
} = {}) {
  const { lang, t } = useAppPreferences();
  const { user } = useAuth();
  const [routines, setRoutines] = useState<UserRoutineDTO[]>([]);
  const [loadingRoutines, setLoadingRoutines] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncErrorDetail, setSyncErrorDetail] = useState('');

  const [newDraft, setNewDraft] = useState<RoutineDraft>(DEFAULT_DRAFT);
  const [addError, setAddError] = useState('');

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<RoutineDraft>(DEFAULT_DRAFT);
  const [editError, setEditError] = useState('');
  const [exceptionDateDrafts, setExceptionDateDrafts] = useState<Record<string, string>>({});
  const today = getTodayDateStr();

  const fetchRoutines = useCallback(async () => {
    if (!user) {
      setRoutines([]);
      return;
    }
    setLoadingRoutines(true);
    setLoadError(false);
    try {
      const res = await fetch('/api/me/routines', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        setLoadError(true);
        return;
      }
      const data = (await res.json()) as { routines?: UserRoutineDTO[] };
      setRoutines(Array.isArray(data.routines) ? data.routines : []);
    } catch {
      setLoadError(true);
    } finally {
      setLoadingRoutines(false);
    }
  }, [user]);

  useEffect(() => {
    fetchRoutines();
  }, [fetchRoutines, refreshKey]);

  if (!user) return null;

  const dayNames = getDayNames(lang);

  const commitRoutines = async (next: UserRoutineDTO[]): Promise<boolean> => {
    const prev = routines;
    setRoutines(next);
    setSyncStatus('saving');
    setSyncErrorDetail('');
    try {
      const res = await fetch('/api/me/routines', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          routines: next.map((r) => ({
            id: r.id,
            label: r.label,
            days: r.days,
            startMin: r.startMin,
            endMin: r.endMin,
            isPublicLabel: r.isPublicLabel,
            enabled: r.enabled,
            exceptions: r.exceptions || [],
            startDate: r.startDate ?? null,
            endDate: r.endDate ?? null,
          })),
        }),
      });
      if (!res.ok) {
        let errDetail = '';
        try {
          const errBody = (await res.json()) as { error?: unknown; message?: unknown };
          if (errBody?.error === 'SCHEMA_MISSING_COLUMN' && typeof errBody.message === 'string') {
            errDetail = errBody.message;
          }
        } catch {
          // ignore non-JSON error bodies
        }
        setRoutines(prev);
        setSyncErrorDetail(errDetail);
        setSyncStatus('error');
        return false;
      }
      const data = (await res.json()) as { routines?: UserRoutineDTO[] };
      if (Array.isArray(data.routines)) {
        setRoutines(data.routines);
      }
      setSyncStatus('saved');
      onChanged?.();
      return true;
    } catch {
      setRoutines(prev);
      setSyncStatus('error');
      return false;
    }
  };

  const toggleDayInDraft = (
    draft: RoutineDraft,
    dayIdx: number,
    setDraft: (d: RoutineDraft) => void
  ) => {
    const exists = draft.days.includes(dayIdx);
    const nextDays = exists
      ? draft.days.filter((d) => d !== dayIdx)
      : [...draft.days, dayIdx].sort((a, b) => a - b);
    setDraft({ ...draft, days: nextDays });
  };

  const validateDraft = (draft: RoutineDraft): string => {
    if (draft.days.length === 0) return t('toastSelectWeekday');
    if (draft.endMin <= draft.startMin) return t('toastEndAfterStart');
    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      return t('toastRoutineDateRangeInvalid');
    }
    return '';
  };

  const formatRoutinePeriod = (
    startDate?: string | null,
    endDate?: string | null
  ): string | null => {
    if (startDate && endDate) return formatDateSpan(startDate, endDate, lang, true);
    if (startDate) {
      return t('routinePeriodFrom', { date: formatDateSpan(startDate, startDate, lang, true) });
    }
    if (endDate) {
      return t('routinePeriodUntil', { date: formatDateSpan(endDate, endDate, lang, true) });
    }
    return null;
  };

  const handleAddRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateDraft(newDraft);
    if (err) {
      setAddError(err);
      return;
    }
    setAddError('');
    const created: UserRoutineDTO = {
      id: `ur-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      label: newDraft.label.trim(),
      days: [...newDraft.days].sort((a, b) => a - b),
      startMin: newDraft.startMin,
      endMin: newDraft.endMin,
      isPublicLabel: newDraft.isPublicLabel,
      enabled: true,
      exceptions: [],
      startDate: newDraft.startDate || null,
      endDate: newDraft.endDate || null,
      createdAt: Date.now(),
    };
    const ok = await commitRoutines([...routines, created]);
    if (ok) {
      setNewDraft({ ...DEFAULT_DRAFT, label: '' });
    }
  };

  const startEditing = (idx: number) => {
    const r = routines[idx];
    setEditingIndex(idx);
    setEditError('');
    setEditDraft({
      label: r.label,
      days: [...r.days].sort((a, b) => a - b),
      startMin: r.startMin,
      endMin: r.endMin,
      isPublicLabel: r.isPublicLabel,
      enabled: r.enabled,
      exceptions: [...(r.exceptions || [])],
      startDate: r.startDate || '',
      endDate: r.endDate || '',
    });
  };

  const handleSaveEdit = async (idx: number) => {
    const err = validateDraft(editDraft);
    if (err) {
      setEditError(err);
      return;
    }
    const next = routines.map((item, i) =>
      i === idx
        ? {
            ...item,
            label: editDraft.label.trim(),
            days: [...editDraft.days].sort((a, b) => a - b),
            startMin: editDraft.startMin,
            endMin: editDraft.endMin,
            isPublicLabel: editDraft.isPublicLabel,
            enabled: editDraft.enabled,
            exceptions: [...editDraft.exceptions],
            startDate: editDraft.startDate || null,
            endDate: editDraft.endDate || null,
          }
        : item
    );
    const ok = await commitRoutines(next);
    if (ok) {
      setEditingIndex(null);
      setEditError('');
    }
  };

  const handleToggleEnabled = (idx: number) => {
    const next = routines.map((item, i) =>
      i === idx ? { ...item, enabled: !item.enabled } : item
    );
    commitRoutines(next);
  };

  const handleTogglePublic = (idx: number) => {
    const next = routines.map((item, i) =>
      i === idx ? { ...item, isPublicLabel: !item.isPublicLabel } : item
    );
    commitRoutines(next);
  };

  const handleAddExceptionDate = (idx: number, routineId: string) => {
    const dateStr = exceptionDateDrafts[routineId] || today;
    if (!dateStr) return;
    const target = routines[idx];
    const current = target.exceptions || [];
    if (current.includes(dateStr)) return;
    const next = routines.map((item, i) =>
      i === idx
        ? { ...item, exceptions: [...current, dateStr].sort() }
        : item
    );
    commitRoutines(next);
  };

  const handleRemoveExceptionDate = (idx: number, dateStr: string) => {
    const target = routines[idx];
    const next = routines.map((item, i) =>
      i === idx
        ? { ...item, exceptions: (target.exceptions || []).filter((d) => d !== dateStr) }
        : item
    );
    commitRoutines(next);
  };

  const handleDelete = (idx: number) => {
    const next = routines.filter((_, i) => i !== idx);
    commitRoutines(next);
    if (editingIndex === idx) {
      setEditingIndex(null);
      setEditError('');
    } else if (editingIndex !== null && editingIndex > idx) {
      setEditingIndex(editingIndex - 1);
    }
  };

  return (
    <section id="routines" className="space-y-4 scroll-mt-20">
      <Panel
        title={t('accountRoutinesTitle')}
        subtitle={t('accountRoutinesDesc')}
        action={
          <div className="flex items-center gap-2">
            {syncStatus === 'saving' ? (
              <Badge tone="neutral">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                <span>{t('savingStatus')}</span>
              </Badge>
            ) : syncStatus === 'saved' ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span>{t('savedSyncedStatus')}</span>
              </Badge>
            ) : null}
            {!loadingRoutines ? <Badge tone="brand">{routines.length}</Badge> : null}
          </div>
        }
        bodyClassName="space-y-5"
      >
        {syncStatus === 'error' ? (
          <Alert kind="error">{syncErrorDetail || t('syncErrorStatus')}</Alert>
        ) : null}

        {loadError ? (
          <Alert
            kind="error"
            action={
              <Button variant="secondary" size="sm" onClick={fetchRoutines}>
                {t('retryBtn')}
              </Button>
            }
          >
            {t('toastActionFailed')}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <form
            onSubmit={handleAddRoutine}
            className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4 dark:border-[#242e3d] dark:bg-[#131922]"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('addRoutineTitle')}
            </h3>

            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>{lang === 'zh' ? '作息標籤' : 'Label'}</span>
              <input
                type="text"
                value={newDraft.label}
                onChange={(e) => setNewDraft({ ...newDraft, label: e.target.value })}
                placeholder={t('routineLabelPlaceholder')}
                className={INPUT_CLASS}
              />
            </label>

            <div className="space-y-2">
              <span className={LABEL_CLASS}>{t('weekdaysLabel')}</span>
              <div className="flex flex-wrap gap-1.5">
                {dayNames.map((day, idx) => {
                  const selected = newDraft.days.includes(idx);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleDayInDraft(newDraft, idx, setNewDraft)}
                      className={cx(
                        'min-h-[38px] min-w-[44px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        selected
                          ? 'border-brand-700 bg-brand-700 text-white dark:border-teal-600 dark:bg-teal-600'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-brand-600 hover:bg-brand-50 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-300 dark:hover:bg-teal-950/50'
                      )}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('timeRangeLabel')}</span>
              <div className="grid grid-cols-2 gap-3">
                <select
                  aria-label={t('dailyStartLabel')}
                  value={newDraft.startMin}
                  onChange={(e) =>
                    setNewDraft({ ...newDraft, startMin: Number(e.target.value) })
                  }
                  className={INPUT_CLASS}
                >
                  {TIME_STEPS.slice(0, -1).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t('dailyEndLabel')}
                  value={newDraft.endMin}
                  onChange={(e) =>
                    setNewDraft({ ...newDraft, endMin: Number(e.target.value) })
                  }
                  className={INPUT_CLASS}
                >
                  {TIME_STEPS.slice(1).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('routinePeriodLabel')}</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{t('routineStartDateLabel')}</span>
                    {newDraft.startDate ? (
                      <button
                        type="button"
                        onClick={() => setNewDraft({ ...newDraft, startDate: '' })}
                        className="text-brand-700 hover:underline dark:text-teal-400 cursor-pointer"
                      >
                        {t('clearDateBtn')}
                      </button>
                    ) : null}
                  </div>
                  <DatePicker
                    value={newDraft.startDate}
                    onChange={(val) =>
                      setNewDraft({
                        ...newDraft,
                        startDate: val,
                        endDate:
                          val && newDraft.endDate && newDraft.endDate < val
                            ? val
                            : newDraft.endDate,
                      })
                    }
                    lang={lang}
                    compact
                    clearable
                    placeholder={t('routinePeriodAny')}
                    ariaLabel={t('routineStartDateLabel')}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{t('routineEndDateLabel')}</span>
                    {newDraft.endDate ? (
                      <button
                        type="button"
                        onClick={() => setNewDraft({ ...newDraft, endDate: '' })}
                        className="text-brand-700 hover:underline dark:text-teal-400 cursor-pointer"
                      >
                        {t('clearDateBtn')}
                      </button>
                    ) : null}
                  </div>
                  <DatePicker
                    value={newDraft.endDate}
                    min={newDraft.startDate || undefined}
                    onChange={(val) => setNewDraft({ ...newDraft, endDate: val })}
                    lang={lang}
                    compact
                    clearable
                    placeholder={t('routinePeriodAny')}
                    ariaLabel={t('routineEndDateLabel')}
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('routinePeriodHint')}
              </p>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={!newDraft.isPublicLabel}
                onChange={(e) =>
                  setNewDraft({ ...newDraft, isPublicLabel: !e.target.checked })
                }
                className="h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
              />
              <span>{t('keepLabelPrivate')}</span>
            </label>

            {addError ? <Alert kind="error">{addError}</Alert> : null}

            <Button type="submit" variant="primary" block busy={syncStatus === 'saving'}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('saveRoutineAction')}</span>
            </Button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {loadingRoutines ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ) : routines.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-8 text-center dark:border-[#242e3d]">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-teal-950/60 dark:text-teal-300">
                  <Clock className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="max-w-sm text-sm text-slate-600 dark:text-slate-400">
                  {t('noSavedRoutines')}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {routines.map((routine, idx) => {
                  const isEditing = editingIndex === idx;
                  return (
                    <Card
                      key={routine.id || `${routine.label}-${idx}`}
                      padding="sm"
                      className={cx(
                        'bg-slate-50/70 dark:bg-[#131922]',
                        !routine.enabled && !isEditing && 'opacity-75'
                      )}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <input
                            type="text"
                            value={editDraft.label}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, label: e.target.value })
                            }
                            placeholder={t('routineLabelPlaceholder')}
                            className={INPUT_CLASS}
                          />

                          <div className="flex flex-wrap gap-1.5">
                            {dayNames.map((day, dIdx) => {
                              const selected = editDraft.days.includes(dIdx);
                              return (
                                <button
                                  key={day}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() =>
                                    toggleDayInDraft(editDraft, dIdx, setEditDraft)
                                  }
                                  className={cx(
                                    'min-h-[36px] min-w-[40px] rounded-lg border px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                                    selected
                                      ? 'border-brand-700 bg-brand-700 text-white dark:border-teal-600 dark:bg-teal-600'
                                      : 'border-slate-300 bg-white text-slate-700 hover:border-brand-600 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-300'
                                  )}
                                >
                                  {day}
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <select
                              aria-label={t('dailyStartLabel')}
                              value={editDraft.startMin}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, startMin: Number(e.target.value) })
                              }
                              className={INPUT_CLASS}
                            >
                              {TIME_STEPS.slice(0, -1).map((m) => (
                                <option key={m} value={m}>
                                  {formatMinutes(m)}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label={t('dailyEndLabel')}
                              value={editDraft.endMin}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, endMin: Number(e.target.value) })
                              }
                              className={INPUT_CLASS}
                            >
                              {TIME_STEPS.slice(1).map((m) => (
                                <option key={m} value={m}>
                                  {formatMinutes(m)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <span className={LABEL_CLASS}>{t('routinePeriodLabel')}</span>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                                  <span>{t('routineStartDateLabel')}</span>
                                  {editDraft.startDate ? (
                                    <button
                                      type="button"
                                      onClick={() => setEditDraft({ ...editDraft, startDate: '' })}
                                      className="text-brand-700 hover:underline dark:text-teal-400 cursor-pointer"
                                    >
                                      {t('clearDateBtn')}
                                    </button>
                                  ) : null}
                                </div>
                                <DatePicker
                                  value={editDraft.startDate}
                                  onChange={(val) =>
                                    setEditDraft({
                                      ...editDraft,
                                      startDate: val,
                                      endDate:
                                        val && editDraft.endDate && editDraft.endDate < val
                                          ? val
                                          : editDraft.endDate,
                                    })
                                  }
                                  lang={lang}
                                  compact
                                  clearable
                                  placeholder={t('routinePeriodAny')}
                                  ariaLabel={t('routineStartDateLabel')}
                                />
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                                  <span>{t('routineEndDateLabel')}</span>
                                  {editDraft.endDate ? (
                                    <button
                                      type="button"
                                      onClick={() => setEditDraft({ ...editDraft, endDate: '' })}
                                      className="text-brand-700 hover:underline dark:text-teal-400 cursor-pointer"
                                    >
                                      {t('clearDateBtn')}
                                    </button>
                                  ) : null}
                                </div>
                                <DatePicker
                                  value={editDraft.endDate}
                                  min={editDraft.startDate || undefined}
                                  onChange={(val) => setEditDraft({ ...editDraft, endDate: val })}
                                  lang={lang}
                                  compact
                                  clearable
                                  placeholder={t('routinePeriodAny')}
                                  ariaLabel={t('routineEndDateLabel')}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editDraft.enabled}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, enabled: e.target.checked })
                                }
                                className="h-4 w-4 rounded accent-brand-700 dark:accent-teal-500"
                              />
                              <span>{lang === 'zh' ? '啟用此作息' : 'Enabled'}</span>
                            </label>

                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!editDraft.isPublicLabel}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    isPublicLabel: !e.target.checked,
                                  })
                                }
                                className="h-4 w-4 rounded accent-brand-700 dark:accent-teal-500"
                              />
                              <span>{t('keepLabelPrivate')}</span>
                            </label>
                          </div>

                          <div className="pt-2 border-t border-slate-200/80 dark:border-[#242e3d] space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="font-medium text-slate-600 dark:text-slate-400">
                                {t('routineExceptionsTitle')}:
                              </span>
                              {editDraft.exceptions.length === 0 ? (
                                <span className="text-slate-400 dark:text-slate-500">
                                  {t('noRoutineExceptions')}
                                </span>
                              ) : (
                                editDraft.exceptions.map((exDate) => (
                                  <button
                                    key={exDate}
                                    type="button"
                                    onClick={() =>
                                      setEditDraft({
                                        ...editDraft,
                                        exceptions: editDraft.exceptions.filter((d) => d !== exDate),
                                      })
                                    }
                                    title={t('deleteBtn')}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80 transition-colors cursor-pointer"
                                  >
                                    <span>{formatDateWithDay(exDate, lang)}</span>
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                ))
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="w-40">
                                <DatePicker
                                  value={exceptionDateDrafts[routine.id] || today}
                                  onChange={(val) =>
                                    setExceptionDateDrafts((prev) => ({
                                      ...prev,
                                      [routine.id]: val,
                                    }))
                                  }
                                  lang={lang}
                                  compact
                                  ariaLabel={t('routineExceptionsTitle')}
                                />
                              </div>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  const d = exceptionDateDrafts[routine.id] || today;
                                  if (!d || editDraft.exceptions.includes(d)) return;
                                  setEditDraft({
                                    ...editDraft,
                                    exceptions: [...editDraft.exceptions, d].sort(),
                                  });
                                }}
                                className="!min-h-[30px]"
                              >
                                <Plus className="h-3 w-3" aria-hidden="true" />
                                <span>{t('addExceptionDateBtn')}</span>
                              </Button>
                            </div>
                          </div>

                          {editError ? <Alert kind="error">{editError}</Alert> : null}

                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setEditingIndex(null);
                                setEditError('');
                              }}
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t('cancelBtn')}</span>
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleSaveEdit(idx)}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t('saveBtn')}</span>
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={routine.enabled}
                              onChange={() => handleToggleEnabled(idx)}
                              aria-label={routine.label || t('untitledRecurring')}
                              className="mt-1 h-4 w-4 shrink-0 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
                            />

                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={cx(
                                    'text-sm font-semibold text-slate-900 dark:text-slate-100',
                                    !routine.enabled &&
                                      'line-through text-slate-500 dark:text-slate-400'
                                  )}
                                >
                                  {routine.label || t('untitledRecurring')}
                                </span>
                                <Badge tone={routine.enabled ? 'brand' : 'neutral'}>
                                  {routine.enabled
                                    ? lang === 'zh'
                                      ? '已啟用'
                                      : 'Enabled'
                                    : lang === 'zh'
                                    ? '已停用'
                                    : 'Paused'}
                                </Badge>
                                <button
                                  type="button"
                                  onClick={() => handleTogglePublic(idx)}
                                  title={
                                    routine.isPublicLabel
                                      ? t('publicLabelBtn')
                                      : t('privateLabelBtn')
                                  }
                                  className="cursor-pointer"
                                >
                                  <Badge
                                    tone={routine.isPublicLabel ? 'success' : 'warning'}
                                  >
                                    {routine.isPublicLabel ? (
                                      <Eye className="h-3 w-3" aria-hidden="true" />
                                    ) : (
                                      <EyeOff className="h-3 w-3" aria-hidden="true" />
                                    )}
                                    <span>
                                      {routine.isPublicLabel
                                        ? t('publicTag')
                                        : t('privateTag')}
                                    </span>
                                  </Badge>
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  {formatMinutes(routine.startMin)} –{' '}
                                  {formatMinutes(routine.endMin)}
                                </span>
                                <span>·</span>
                                <div className="flex flex-wrap gap-1">
                                  {routine.days.map((d) => (
                                    <Badge key={d} tone="neutral">
                                      {dayNames[d]}
                                    </Badge>
                                  ))}
                                </div>
                              </div>

                              {(() => {
                                const periodText = formatRoutinePeriod(
                                  routine.startDate,
                                  routine.endDate
                                );
                                if (!periodText) return null;
                                return (
                                  <div className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-300">
                                    <CalendarRange className="h-3 w-3 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                                    <span>{periodText}</span>
                                  </div>
                                );
                              })()}

                              <div className="pt-2 border-t border-slate-200/80 dark:border-[#242e3d] space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className="font-medium text-slate-600 dark:text-slate-400">
                                    {t('routineExceptionsTitle')}:
                                  </span>
                                  {(routine.exceptions || []).length === 0 ? (
                                    <span className="text-slate-400 dark:text-slate-500">
                                      {t('noRoutineExceptions')}
                                    </span>
                                  ) : (
                                    (routine.exceptions || []).map((exDate) => (
                                      <button
                                        key={exDate}
                                        type="button"
                                        onClick={() => handleRemoveExceptionDate(idx, exDate)}
                                        title={t('deleteBtn')}
                                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80 transition-colors cursor-pointer"
                                      >
                                        <span>{formatDateWithDay(exDate, lang)}</span>
                                        <X className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    ))
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <div className="w-40">
                                    <DatePicker
                                      value={exceptionDateDrafts[routine.id] || today}
                                      onChange={(val) =>
                                        setExceptionDateDrafts((prev) => ({
                                          ...prev,
                                          [routine.id]: val,
                                        }))
                                      }
                                      lang={lang}
                                      compact
                                      ariaLabel={t('routineExceptionsTitle')}
                                    />
                                  </div>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => handleAddExceptionDate(idx, routine.id)}
                                    className="!min-h-[30px]"
                                  >
                                    <Plus className="h-3 w-3" aria-hidden="true" />
                                    <span>{t('addExceptionDateBtn')}</span>
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-1.5 shrink-0">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => startEditing(idx)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t('editBtn')}</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(idx)}
                              aria-label={t('deleteBtn')}
                              className="text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t('deleteBtn')}</span>
                            </Button>
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Panel>
    </section>
  );
}
