'use client';

import {
  CalendarCheck2,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { Alert, Badge, Button, Card, Panel, Skeleton, cx } from '@/components/ui';
import { PRESET_COLORS } from '@/lib/colors';
import { isDateWithinRoutinePeriod } from '@/lib/consensus';
import {
  addDays,
  formatDateWithDay,
  formatMinutes,
  getCompactDayNames,
  getDateRangeArray,
  getDayNames,
  getMonthNames,
  getTodayDateStr,
  getWeekdayMon0,
} from '@/lib/dates';
import type { UserBusyBlockDTO, UserRoutineDTO } from '@/lib/types';

const TIME_STEPS: number[] = Array.from({ length: 97 }, (_, i) => i * 15);

function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

function formatMonthHeading(monthStr: string, lang: 'en' | 'zh'): string {
  const [y, m] = monthStr.split('-').map(Number);
  if (lang === 'zh') return `${y}年${m}月`;
  return `${getMonthNames('en')[m - 1]} ${y}`;
}

interface PersonalCalendarProps {
  refreshKey?: number;
  onScheduleChanged?: () => void;
}

export function PersonalCalendar({ refreshKey = 0, onScheduleChanged }: PersonalCalendarProps) {
  const { lang, t } = useAppPreferences();
  const { user } = useAuth();
  const today = getTodayDateStr();

  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [routines, setRoutines] = useState<UserRoutineDTO[]>([]);
  const [busyBlocks, setBusyBlocks] = useState<UserBusyBlockDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [mutating, setMutating] = useState(false);
  const [actionError, setActionError] = useState('');
  const [dayFreeNote, setDayFreeNote] = useState('');
  const [showPartialForm, setShowPartialForm] = useState(false);
  const [partialStartMin, setPartialStartMin] = useState(540);
  const [partialEndMin, setPartialEndMin] = useState(1080);
  const [partialLabel, setPartialLabel] = useState('');
  const [partialPrivate, setPartialPrivate] = useState(true);

  const fetchPersonalSchedule = useCallback(async () => {
    if (!user) {
      setRoutines([]);
      setBusyBlocks([]);
      return;
    }
    setLoading(true);
    setLoadError(false);
    try {
      const [rRes, bRes] = await Promise.all([
        fetch('/api/me/routines', { credentials: 'include', cache: 'no-store' }),
        fetch('/api/me/busy-blocks', { credentials: 'include', cache: 'no-store' }),
      ]);
      if (!rRes.ok || !bRes.ok) {
        setLoadError(true);
        return;
      }
      const rJson = (await rRes.json()) as { routines?: UserRoutineDTO[] };
      const bJson = (await bRes.json()) as { busyBlocks?: UserBusyBlockDTO[] };
      setRoutines(Array.isArray(rJson.routines) ? rJson.routines : []);
      setBusyBlocks(Array.isArray(bJson.busyBlocks) ? bJson.busyBlocks : []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchPersonalSchedule();
  }, [fetchPersonalSchedule, refreshKey]);

  const userColor = user?.defaultColor || PRESET_COLORS[0];

  const { monthStart, monthEnd, gridDates } = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mStart = `${month}-01`;
    const mEnd = `${month}-${String(lastDay).padStart(2, '0')}`;
    const gridStart = addDays(mStart, -getWeekdayMon0(mStart));
    const gridEnd = addDays(mEnd, 6 - getWeekdayMon0(mEnd));
    return {
      monthStart: mStart,
      monthEnd: mEnd,
      gridDates: getDateRangeArray(gridStart, gridEnd),
    };
  }, [month]);

  const dayMap = useMemo(() => {
    const map = new Map<
      string,
      {
        manualBlocks: UserBusyBlockDTO[];
        confirmedBlocks: UserBusyBlockDTO[];
        activeRoutines: UserRoutineDTO[];
        excludedRoutines: UserRoutineDTO[];
      }
    >();

    for (const dateStr of gridDates) {
      if (dateStr < monthStart || dateStr > monthEnd) continue;
      const wd = getWeekdayMon0(dateStr);
      const manualBlocks: UserBusyBlockDTO[] = [];
      const confirmedBlocks: UserBusyBlockDTO[] = [];
      for (const b of busyBlocks) {
        if (dateStr < b.dateStart || dateStr > b.dateEnd) continue;
        if (b.source === 'confirmedEvent') confirmedBlocks.push(b);
        else manualBlocks.push(b);
      }

      const activeRoutines: UserRoutineDTO[] = [];
      const excludedRoutines: UserRoutineDTO[] = [];
      for (const r of routines) {
        if (!r.enabled || !r.days.includes(wd) || !isDateWithinRoutinePeriod(r, dateStr)) continue;
        if ((r.exceptions || []).includes(dateStr)) excludedRoutines.push(r);
        else activeRoutines.push(r);
      }

      map.set(dateStr, {
        manualBlocks,
        confirmedBlocks,
        activeRoutines,
        excludedRoutines,
      });
    }
    return map;
  }, [gridDates, monthStart, monthEnd, busyBlocks, routines]);

  if (!user) return null;

  const activeDate =
    selectedDate >= monthStart && selectedDate <= monthEnd
      ? selectedDate
      : today >= monthStart && today <= monthEnd
      ? today
      : monthStart;

  const selectedDay = dayMap.get(activeDate) || {
    manualBlocks: [],
    confirmedBlocks: [],
    activeRoutines: [],
    excludedRoutines: [],
  };

  const totalBusyCount =
    selectedDay.manualBlocks.length +
    selectedDay.confirmedBlocks.length +
    selectedDay.activeRoutines.length;

  const hasAllDayBusyBlock = selectedDay.manualBlocks.some(
    (b) =>
      b.dateStart === activeDate &&
      b.dateEnd === activeDate &&
      b.startMin === null &&
      b.endMin === null
  );

  const commitRoutinesPatch = async (nextRoutines: UserRoutineDTO[]) => {
    const prev = routines;
    setRoutines(nextRoutines);
    setMutating(true);
    setActionError('');
    try {
      const res = await fetch('/api/me/routines', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          routines: nextRoutines.map((r) => ({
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
        setRoutines(prev);
        setActionError(t('toastActionFailed'));
        return;
      }
      const data = (await res.json()) as { routines?: UserRoutineDTO[] };
      if (Array.isArray(data.routines)) {
        setRoutines(data.routines);
      }
      onScheduleChanged?.();
    } catch {
      setRoutines(prev);
      setActionError(t('toastActionFailed'));
    } finally {
      setMutating(false);
    }
  };

  const handleMarkDayBusy = async () => {
    if (hasAllDayBusyBlock) return;
    setActionError('');
    setDayFreeNote('');
    const prevBlocks = busyBlocks;
    const tempBlock: UserBusyBlockDTO = {
      id: `temp-${Date.now()}`,
      userId: user.id,
      dateStart: activeDate,
      dateEnd: activeDate,
      startMin: null,
      endMin: null,
      label: '',
      isPublicLabel: false,
      createdAt: Date.now(),
      source: 'manual',
    };
    setBusyBlocks([...prevBlocks, tempBlock]);
    setMutating(true);
    try {
      const res = await fetch('/api/me/busy-blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          dateStart: activeDate,
          dateEnd: activeDate,
          startMin: null,
          endMin: null,
          label: '',
          isPublicLabel: false,
        }),
      });
      if (!res.ok) {
        setBusyBlocks(prevBlocks);
        setActionError(t('toastActionFailed'));
        return;
      }
      const json = (await res.json()) as { busyBlocks?: UserBusyBlockDTO[] };
      if (Array.isArray(json.busyBlocks)) setBusyBlocks(json.busyBlocks);
      onScheduleChanged?.();
    } catch {
      setBusyBlocks(prevBlocks);
      setActionError(t('toastActionFailed'));
    } finally {
      setMutating(false);
    }
  };

  const handleMarkDayFree = async () => {
    setActionError('');
    setDayFreeNote('');
    const prevBlocks = busyBlocks;
    const prevRoutines = routines;
    const wd = getWeekdayMon0(activeDate);

    const nextBlocks: UserBusyBlockDTO[] = [];
    for (const b of prevBlocks) {
      if (b.source === 'confirmedEvent' || activeDate < b.dateStart || activeDate > b.dateEnd) {
        nextBlocks.push(b);
        continue;
      }
      if (b.dateStart < activeDate) {
        nextBlocks.push({ ...b, id: `${b.id}-l`, dateEnd: addDays(activeDate, -1) });
      }
      if (b.dateEnd > activeDate) {
        nextBlocks.push({ ...b, id: `${b.id}-r`, dateStart: addDays(activeDate, 1) });
      }
    }
    const nextRoutines = prevRoutines.map((r) =>
      r.enabled && r.days.includes(wd)
        ? {
            ...r,
            exceptions: (r.exceptions || []).includes(activeDate)
              ? r.exceptions
              : [...(r.exceptions || []), activeDate].sort(),
          }
        : r
    );
    setBusyBlocks(nextBlocks);
    setRoutines(nextRoutines);
    setMutating(true);

    try {
      const res = await fetch('/api/me/day-free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ date: activeDate }),
      });
      if (!res.ok) {
        setBusyBlocks(prevBlocks);
        setRoutines(prevRoutines);
        setActionError(t('toastActionFailed'));
        return;
      }
      await fetchPersonalSchedule();
      onScheduleChanged?.();
      if (selectedDay.confirmedBlocks.length > 0) {
        setDayFreeNote(t('dayFreeConfirmedNote'));
      }
    } catch {
      setBusyBlocks(prevBlocks);
      setRoutines(prevRoutines);
      setActionError(t('toastActionFailed'));
    } finally {
      setMutating(false);
    }
  };

  const handleAddPartialBusy = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    if (partialEndMin <= partialStartMin) {
      setActionError(t('toastEndAfterStart'));
      return;
    }
    setMutating(true);
    try {
      const res = await fetch('/api/me/busy-blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          dateStart: activeDate,
          dateEnd: activeDate,
          startMin: partialStartMin,
          endMin: partialEndMin,
          label: partialLabel.trim(),
          isPublicLabel: !partialPrivate,
        }),
      });
      if (!res.ok) {
        setActionError(t('toastActionFailed'));
        return;
      }
      const json = (await res.json()) as { busyBlocks?: UserBusyBlockDTO[] };
      if (Array.isArray(json.busyBlocks)) setBusyBlocks(json.busyBlocks);
      setPartialLabel('');
      setShowPartialForm(false);
      onScheduleChanged?.();
    } catch {
      setActionError(t('toastActionFailed'));
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    const prevBlocks = busyBlocks;
    setBusyBlocks(prevBlocks.filter((b) => b.id !== blockId));
    setMutating(true);
    try {
      const res = await fetch(`/api/me/busy-blocks?id=${encodeURIComponent(blockId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        setBusyBlocks(prevBlocks);
        setActionError(t('toastActionFailed'));
        return;
      }
      const json = (await res.json()) as { busyBlocks?: UserBusyBlockDTO[] };
      if (Array.isArray(json.busyBlocks)) setBusyBlocks(json.busyBlocks);
      onScheduleChanged?.();
    } catch {
      setBusyBlocks(prevBlocks);
      setActionError(t('toastActionFailed'));
    } finally {
      setMutating(false);
    }
  };

  const handleToggleRoutineDayOff = (routineId: string, addExclusion: boolean) => {
    const next = routines.map((r) => {
      if (r.id !== routineId) return r;
      const cur = r.exceptions || [];
      const updated = addExclusion
        ? cur.includes(activeDate)
          ? cur
          : [...cur, activeDate].sort()
        : cur.filter((d) => d !== activeDate);
      return { ...r, exceptions: updated };
    });
    void commitRoutinesPatch(next);
  };

  const desktopDays = getDayNames(lang);
  const compactDays = getCompactDayNames(lang);

  return (
    <section id="my-calendar" className="space-y-4 scroll-mt-20">
      <Panel
        title={t('personalCalendarTitle')}
        subtitle={t('personalCalendarSubtitle')}
        action={
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: userColor }}
              />
              {t('legendPersonalBusy')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-700 dark:bg-teal-400" />
              {t('legendPersonalEvent')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              {t('legendPersonalDayOff')}
            </span>
          </div>
        }
        bodyClassName="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              aria-label={t('prevMonthBtn')}
              className="!min-h-[36px] !px-2.5"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <div className="min-w-[110px] text-center text-sm font-semibold text-slate-900 dark:text-slate-100">
              {formatMonthHeading(month, lang)}
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              aria-label={t('nextMonthBtn')}
              className="!min-h-[36px] !px-2.5"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const cur = getTodayDateStr();
                setMonth(cur.slice(0, 7));
                setSelectedDate(cur);
              }}
              className="!min-h-[36px]"
            >
              {t('todayBtn')}
            </Button>
          </div>
        </div>

        {loadError ? (
          <Alert
            kind="error"
            action={
              <Button variant="secondary" size="sm" onClick={fetchPersonalSchedule}>
                {t('retryBtn')}
              </Button>
            }
          >
            {t('toastActionFailed')}
          </Alert>
        ) : loading && busyBlocks.length === 0 && routines.length === 0 ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : (
          <>
            <div>
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {desktopDays.map((d, idx) => (
                  <div
                    key={d}
                    className="py-1 text-center text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    <span className="sm:hidden">{compactDays[idx]}</span>
                    <span className="hidden sm:inline">{d}</span>
                  </div>
                ))}
              </div>

              <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-1.5">
                {gridDates.map((dateStr) => {
                  const inMonth = dateStr >= monthStart && dateStr <= monthEnd;
                  const dayNum = Number(dateStr.split('-')[2]);

                  if (!inMonth) {
                    return (
                      <div
                        key={dateStr}
                        className="min-h-[52px] sm:min-h-[72px] rounded-lg border border-slate-200/70 bg-slate-100/70 p-1 sm:p-1.5 text-xs text-slate-400 opacity-50 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-500"
                      >
                        {dayNum}
                      </div>
                    );
                  }

                  const info = dayMap.get(dateStr) || {
                    manualBlocks: [],
                    confirmedBlocks: [],
                    activeRoutines: [],
                    excludedRoutines: [],
                  };
                  const busyCount =
                    info.manualBlocks.length +
                    info.confirmedBlocks.length +
                    info.activeRoutines.length;
                  const isBusy = busyCount > 0;
                  const hasDayOff = info.excludedRoutines.length > 0;
                  const isSelected = activeDate === dateStr;
                  const isToday = dateStr === today;

                  const cellBg = isBusy
                    ? `color-mix(in srgb, ${userColor} 15%, var(--card))`
                    : 'var(--card)';

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => {
                        setSelectedDate(dateStr);
                        setActionError('');
                        setDayFreeNote('');
                      }}
                      className={cx(
                        'min-h-[52px] sm:min-h-[72px] rounded-lg border p-1 sm:p-1.5 text-left transition-colors relative flex flex-col justify-between cursor-pointer',
                        isSelected
                          ? 'border-brand-700 ring-2 ring-brand-700/40 dark:border-teal-400 dark:ring-teal-400/40'
                          : 'border-slate-300 hover:border-brand-600 dark:border-[#2c384a] dark:hover:border-teal-500',
                        isBusy ? 'own-busy-pattern' : hasDayOff ? 'exception-pattern' : ''
                      )}
                      style={{ backgroundColor: cellBg }}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span
                          className={cx(
                            'text-xs font-semibold leading-tight',
                            isToday
                              ? 'inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-brand-700 px-1 text-white dark:bg-teal-600'
                              : 'text-slate-900 dark:text-slate-100'
                          )}
                        >
                          {dayNum}
                        </span>
                        {!isBusy && !hasDayOff ? (
                          <span className="hidden sm:inline-block h-2 w-2 rounded-full bg-emerald-500/80" />
                        ) : null}
                        {hasDayOff ? (
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                        ) : null}
                      </div>

                      {isBusy ? (
                        <div className="mt-1 space-y-0.5 w-full">
                          {info.activeRoutines.length > 0 ? (
                            <div
                              className="h-1 sm:h-1.5 rounded-full opacity-90"
                              style={{ backgroundColor: userColor }}
                            />
                          ) : null}
                          {info.manualBlocks.length > 0 ? (
                            <div
                              className="h-1 sm:h-1.5 rounded-full opacity-90"
                              style={{ backgroundColor: userColor }}
                            />
                          ) : null}
                          {info.confirmedBlocks.length > 0 ? (
                            <div className="h-1 sm:h-1.5 rounded-full bg-brand-700 dark:bg-teal-400" />
                          ) : null}
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <Card
              padding="sm"
              className="bg-slate-50/80 dark:bg-[#131922] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {formatDateWithDay(activeDate, lang)}
                  </h3>
                  <Badge tone={totalBusyCount === 0 ? 'success' : 'warning'}>
                    {totalBusyCount === 0
                      ? t('personalDayFreeStatus')
                      : t('personalDayBusyStatus', { n: totalBusyCount })}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={hasAllDayBusyBlock ? 'secondary' : 'primary'}
                    size="sm"
                    busy={mutating}
                    disabled={hasAllDayBusyBlock}
                    onClick={handleMarkDayBusy}
                  >
                    {t('markDayBusyBtn')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    busy={mutating}
                    onClick={handleMarkDayFree}
                    className="border-emerald-300 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                  >
                    <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('markDayFreeBtn')}</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowPartialForm((v) => !v)}
                  >
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('addPartialBusyBtn')}</span>
                  </Button>
                </div>
              </div>

              {actionError ? <Alert kind="error">{actionError}</Alert> : null}
              {dayFreeNote ? <Alert kind="info">{dayFreeNote}</Alert> : null}

              {showPartialForm ? (
                <form
                  onSubmit={handleAddPartialBusy}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-3 dark:border-[#242e3d] dark:bg-[#161d27]"
                >
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <select
                      aria-label={t('dailyStartLabel')}
                      value={partialStartMin}
                      onChange={(e) => setPartialStartMin(Number(e.target.value))}
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100"
                    >
                      {TIME_STEPS.slice(0, -1).map((m) => (
                        <option key={m} value={m}>
                          {formatMinutes(m)}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={t('dailyEndLabel')}
                      value={partialEndMin}
                      onChange={(e) => setPartialEndMin(Number(e.target.value))}
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100"
                    >
                      {TIME_STEPS.slice(1).map((m) => (
                        <option key={m} value={m}>
                          {formatMinutes(m)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={partialLabel}
                      onChange={(e) => setPartialLabel(e.target.value)}
                      placeholder={t('busyReasonPlaceholder')}
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={partialPrivate}
                        onChange={(e) => setPartialPrivate(e.target.checked)}
                        className="h-4 w-4 rounded accent-brand-700 dark:accent-teal-500"
                      />
                      <span>{t('keepLabelPrivate')}</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowPartialForm(false)}
                      >
                        {t('cancelBtn')}
                      </Button>
                      <Button type="submit" variant="primary" size="sm" busy={mutating}>
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('saveBtn')}</span>
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}

              {totalBusyCount === 0 && selectedDay.excludedRoutines.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                  <CalendarOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('noUnavailMarked')}</span>
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {selectedDay.confirmedBlocks.map((b) => {
                    const timeStr =
                      b.startMin !== null && b.endMin !== null
                        ? `${formatMinutes(b.startMin)}–${formatMinutes(b.endMin)}`
                        : t('allDayBusyTag');
                    return (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-200 bg-white px-3 py-2 dark:border-teal-800/60 dark:bg-[#161d27]"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <Badge tone="brand">{t('confirmedEventBadge')}</Badge>
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {b.label || t('busyFallback')}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">{timeStr}</span>
                        </div>
                        {b.eventId ? (
                          <Link
                            href={`/e/${b.eventId}`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline dark:text-teal-400 shrink-0"
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span>{t('viewEventLink')}</span>
                          </Link>
                        ) : null}
                      </div>
                    );
                  })}

                  {selectedDay.manualBlocks.map((b) => {
                    const timeStr =
                      b.startMin !== null && b.endMin !== null
                        ? `${formatMinutes(b.startMin)}–${formatMinutes(b.endMin)}`
                        : t('allDayBusyTag');
                    const isSynced = b.id.startsWith('evsync:');
                    return (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-[#242e3d] dark:bg-[#161d27]"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: userColor }}
                          />
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {b.label || t('busyFallback')}
                          </span>
                          <Badge tone="neutral">{timeStr}</Badge>
                          {isSynced ? (
                            <Badge tone="neutral">{t('syncedFromEventBadge')}</Badge>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteBlock(b.id)}
                          aria-label={t('deleteBtn')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}

                  {selectedDay.activeRoutines.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-[#242e3d] dark:bg-[#161d27]"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          ↻ {r.label || t('untitledRecurring')}
                        </span>
                        <Badge tone="neutral">
                          {formatMinutes(r.startMin)}–{formatMinutes(r.endMin)}
                        </Badge>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={mutating}
                        onClick={() => handleToggleRoutineDayOff(r.id, true)}
                        className="!min-h-[28px] !px-2.5 !text-[11px]"
                      >
                        {t('excludeThisDayBtn')}
                      </Button>
                    </div>
                  ))}

                  {selectedDay.excludedRoutines.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-2 dark:border-emerald-800/60 dark:bg-emerald-950/30"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-semibold text-emerald-900 dark:text-emerald-200 line-through truncate">
                          ↻ {r.label || t('untitledRecurring')}
                        </span>
                        <Badge tone="success">{t('routineExcludedTag')}</Badge>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={mutating}
                        onClick={() => handleToggleRoutineDayOff(r.id, false)}
                        className="!min-h-[28px] !px-2 text-emerald-800 dark:text-emerald-300"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>{t('restoreThisDayBtn')}</span>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </Panel>
    </section>
  );
}
