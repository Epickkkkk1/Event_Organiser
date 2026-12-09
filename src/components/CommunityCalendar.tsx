'use client';

import {
  CalendarCheck2,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { UserAvatar } from '@/components/UserAvatar';
import { Alert, Badge, Button, Card, Panel, Skeleton, cx } from '@/components/ui';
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
import type {
  CommunityCalendarMemberDTO,
  CommunityCalendarResponseDTO,
  ViewMode,
} from '@/lib/types';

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

function getHeatmapBg(busyCount: number, totalCount: number): string {
  if (totalCount === 0) return 'var(--content)';
  if (busyCount === 0) return 'color-mix(in srgb, var(--success) 18%, var(--card))';
  const ratio = busyCount / totalCount;
  if (ratio <= 0.34) return 'color-mix(in srgb, var(--warning) 20%, var(--card))';
  if (ratio <= 0.67) return 'color-mix(in srgb, var(--warning) 40%, var(--card))';
  return 'color-mix(in srgb, var(--error) 32%, var(--card))';
}

interface MemberDayReason {
  text: string;
  isAllDay: boolean;
  blockId?: string;
  source?: 'manual' | 'confirmedEvent';
  eventId?: string;
}

function getMemberDayBusyReasons(
  member: CommunityCalendarMemberDTO,
  dateStr: string,
  busyLabel: string,
  recurringFallback: string,
  allDayTag: string,
  formatConfirmedLabel: (title: string) => string
): MemberDayReason[] {
  const reasons: MemberDayReason[] = [];
  const wd = getWeekdayMon0(dateStr);

  for (const b of member.busyBlocks) {
    if (dateStr < b.dateStart || dateStr > b.dateEnd) continue;
    const isAllDay = b.startMin === null || b.endMin === null;
    const timeText = isAllDay
      ? allDayTag
      : `${formatMinutes(b.startMin!)}–${formatMinutes(b.endMin!)}`;
    if (b.source === 'confirmedEvent') {
      const title = b.label
        ? `${formatConfirmedLabel(b.label)} (${timeText})`
        : `${busyLabel} (${timeText})`;
      reasons.push({
        text: title,
        isAllDay,
        source: 'confirmedEvent',
        eventId: b.eventId,
      });
    } else {
      const title = b.label ? `${b.label} (${timeText})` : `${busyLabel} (${timeText})`;
      reasons.push({ text: title, isAllDay, blockId: b.id, source: 'manual' });
    }
  }

  for (const r of member.routines) {
    if (!r.enabled || !r.days.includes(wd) || !isDateWithinRoutinePeriod(r, dateStr)) continue;
    if (r.exceptions?.includes(dateStr)) continue;
    const timeText = `${formatMinutes(r.startMin)}–${formatMinutes(r.endMin)}`;
    const title = r.label ? `${r.label} (${timeText})` : `${recurringFallback} (${timeText})`;
    reasons.push({ text: title, isAllDay: false });
  }

  return reasons;
}

export function CommunityCalendar({ refreshKey = 0 }: { refreshKey?: number }) {
  const { lang, t } = useAppPreferences();
  const today = getTodayDateStr();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [viewMode, setViewMode] = useState<ViewMode>('bars');
  const [spotlightId, setSpotlightId] = useState<string | null>(null);

  const [data, setData] = useState<CommunityCalendarResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [togglingBusy, setTogglingBusy] = useState(false);

  const [showPartialForm, setShowPartialForm] = useState(false);
  const [partialStartMin, setPartialStartMin] = useState(540);
  const [partialEndMin, setPartialEndMin] = useState(1080);
  const [partialLabel, setPartialLabel] = useState('');
  const [partialPrivate, setPartialPrivate] = useState(true);
  const [actionError, setActionError] = useState('');
  const [dayFreeNote, setDayFreeNote] = useState('');

  const fetchCalendar = useCallback(async (targetMonth: string) => {
    setLoading(true);
    setFetchError(false);
    try {
      const res = await fetch(`/api/calendar?month=${encodeURIComponent(targetMonth)}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        setFetchError(true);
        return;
      }
      const json = (await res.json()) as CommunityCalendarResponseDTO;
      setData(json);
    } catch {
      setFetchError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCalendar(month);
  }, [month, refreshKey, fetchCalendar]);

  const members = data?.members || [];
  const viewerId = data?.viewerUserId || null;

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

  const dayAvailabilityMap = useMemo(() => {
    const map = new Map<
      string,
      {
        busyMembers: Array<{ member: CommunityCalendarMemberDTO; reasons: MemberDayReason[] }>;
        freeMembers: CommunityCalendarMemberDTO[];
      }
    >();
    const busyLbl = t('busyFallback');
    const recLbl = t('recurringBusyFallback');
    const allDayLbl = t('allDayBusyTag');
    const formatConfirmedLabel = (title: string) => t('confirmedEventBusyPrefix', { title });

    for (const d of gridDates) {
      if (d < monthStart || d > monthEnd) continue;
      const busyMembers: Array<{ member: CommunityCalendarMemberDTO; reasons: MemberDayReason[] }> = [];
      const freeMembers: CommunityCalendarMemberDTO[] = [];
      for (const member of members) {
        const reasons = getMemberDayBusyReasons(
          member,
          d,
          busyLbl,
          recLbl,
          allDayLbl,
          formatConfirmedLabel
        );
        if (reasons.length > 0) {
          busyMembers.push({ member, reasons });
        } else {
          freeMembers.push(member);
        }
      }
      map.set(d, { busyMembers, freeMembers });
    }
    return map;
  }, [gridDates, monthStart, monthEnd, members, t]);

  const activeDate =
    selectedDate >= monthStart && selectedDate <= monthEnd
      ? selectedDate
      : today >= monthStart && today <= monthEnd
      ? today
      : monthStart;

  const selectedDayInfo = dayAvailabilityMap.get(activeDate) || {
    busyMembers: [],
    freeMembers: members,
  };

  const viewerMember = members.find((m) => m.id === viewerId) || null;
  const viewerBlocksOnSelectedDate = useMemo(() => {
    if (!viewerMember) return [];
    return viewerMember.busyBlocks.filter(
      (b) => b.source !== 'confirmedEvent' && activeDate >= b.dateStart && activeDate <= b.dateEnd
    );
  }, [viewerMember, activeDate]);

  const handleMarkDayBusy = async () => {
    setActionError('');
    setDayFreeNote('');
    const alreadyAllDayBusy = viewerBlocksOnSelectedDate.some(
      (b) => b.dateStart === activeDate && b.dateEnd === activeDate && b.startMin === null && b.endMin === null
    );
    if (alreadyAllDayBusy || !viewerId) return;

    const prevData = data;
    const tempId = `temp-${Date.now()}`;
    setData((prev) =>
      prev
        ? {
            ...prev,
            members: prev.members.map((m) =>
              m.id === viewerId
                ? {
                    ...m,
                    busyBlocks: [
                      ...m.busyBlocks,
                      {
                        id: tempId,
                        userId: viewerId,
                        dateStart: activeDate,
                        dateEnd: activeDate,
                        startMin: null,
                        endMin: null,
                        label: '',
                        isPublicLabel: false,
                        createdAt: Date.now(),
                        source: 'manual',
                      },
                    ],
                  }
                : m
            ),
          }
        : prev
    );

    setTogglingBusy(true);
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
        setData(prevData);
        setActionError(t('toastActionFailed'));
        return;
      }
      await fetchCalendar(month);
    } catch {
      setData(prevData);
      setActionError(t('toastActionFailed'));
    } finally {
      setTogglingBusy(false);
    }
  };

  const handleMarkDayFree = async () => {
    setActionError('');
    setDayFreeNote('');
    if (!viewerId) return;

    const prevData = data;
    const wd = getWeekdayMon0(activeDate);
    setData((prev) =>
      prev
        ? {
            ...prev,
            members: prev.members.map((m) => {
              if (m.id !== viewerId) return m;
              const nextBlocks: typeof m.busyBlocks = [];
              for (const b of m.busyBlocks) {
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
              const nextRoutines = m.routines.map((r) =>
                r.enabled && r.days.includes(wd) && isDateWithinRoutinePeriod(r, activeDate)
                  ? {
                      ...r,
                      exceptions: r.exceptions.includes(activeDate)
                        ? r.exceptions
                        : [...r.exceptions, activeDate],
                    }
                  : r
              );
              return { ...m, busyBlocks: nextBlocks, routines: nextRoutines };
            }),
          }
        : prev
    );

    setTogglingBusy(true);
    try {
      const res = await fetch('/api/me/day-free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ date: activeDate }),
      });
      if (!res.ok) {
        setData(prevData);
        setActionError(t('toastActionFailed'));
        return;
      }
      await fetchCalendar(month);
      const hasConfirmedOnDay = viewerMember?.busyBlocks.some(
        (b) =>
          b.source === 'confirmedEvent' &&
          activeDate >= b.dateStart &&
          activeDate <= b.dateEnd
      );
      if (hasConfirmedOnDay) {
        setDayFreeNote(t('dayFreeConfirmedNote'));
      }
    } catch {
      setData(prevData);
      setActionError(t('toastActionFailed'));
    } finally {
      setTogglingBusy(false);
    }
  };

  const handleAddPartialBusy = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    if (partialEndMin <= partialStartMin) {
      setActionError(t('toastEndAfterStart'));
      return;
    }
    setTogglingBusy(true);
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
      setPartialLabel('');
      setShowPartialForm(false);
      await fetchCalendar(month);
    } catch {
      setActionError(t('toastActionFailed'));
    } finally {
      setTogglingBusy(false);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    const prevData = data;
    if (viewerId) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.map((m) =>
                m.id === viewerId
                  ? { ...m, busyBlocks: m.busyBlocks.filter((b) => b.id !== blockId) }
                  : m
              ),
            }
          : prev
      );
    }
    setTogglingBusy(true);
    try {
      const res = await fetch(`/api/me/busy-blocks?id=${encodeURIComponent(blockId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        setData(prevData);
        setActionError(t('toastActionFailed'));
        return;
      }
      await fetchCalendar(month);
    } catch {
      setData(prevData);
      setActionError(t('toastActionFailed'));
    } finally {
      setTogglingBusy(false);
    }
  };

  const desktopDays = getDayNames(lang);
  const compactDays = getCompactDayNames(lang);
  const hasViewerAllDayBusyBlock = viewerBlocksOnSelectedDate.some(
    (b) => b.dateStart === activeDate && b.dateEnd === activeDate && b.startMin === null && b.endMin === null
  );

  return (
    <Panel
      title={t('communityCalendarTitle')}
      subtitle={t('communityCalendarSubtitle')}
      action={
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-[#2c384a] dark:bg-[#131922]">
            <button
              type="button"
              onClick={() => setViewMode('bars')}
              className={cx(
                'min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'bars'
                  ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              )}
            >
              {t('viewBars')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('heatmap')}
              className={cx(
                'min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'heatmap'
                  ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              )}
            >
              {t('viewHeatmap')}
            </button>
          </div>
        </div>
      }
      bodyClassName="space-y-4"
    >
      {/* Month controls + Member spotlight chips */}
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

        {members.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {members.map((m) => {
              const active = spotlightId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSpotlightId((prev) => (prev === m.id ? null : m.id))}
                  className={cx(
                    'inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-brand-700 bg-brand-50 text-brand-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-500 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-300'
                  )}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: m.color }}
                  />
                  <UserAvatar avatarUrl={m.avatarUrl} name={m.name} color={m.color} size="xs" />
                  <span className="max-w-[90px] truncate">{m.name}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {fetchError ? (
        <Alert
          kind="error"
          action={
            <Button variant="secondary" size="sm" onClick={() => fetchCalendar(month)}>
              {t('retryBtn')}
            </Button>
          }
        >
          {t('toastActionFailed')}
        </Alert>
      ) : loading && !data ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : (
        <>
          {/* Calendar grid */}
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
                      className="min-h-[54px] sm:min-h-[76px] rounded-lg border border-slate-200/70 bg-slate-100/70 p-1 sm:p-1.5 text-xs text-slate-400 opacity-50 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-500"
                    >
                      {dayNum}
                    </div>
                  );
                }

                const dayInfo = dayAvailabilityMap.get(dateStr) || {
                  busyMembers: [],
                  freeMembers: members,
                };
                const isSelected = activeDate === dateStr;
                const isToday = dateStr === today;
                const viewerBusyHere = dayInfo.busyMembers.some((b) => b.member.id === viewerId);

                let cellBg =
                  viewMode === 'heatmap'
                    ? getHeatmapBg(dayInfo.busyMembers.length, members.length)
                    : 'var(--card)';
                if (viewMode === 'bars' && viewerBusyHere && viewerMember) {
                  cellBg = `color-mix(in srgb, ${viewerMember.color} 14%, var(--card))`;
                }

                const barsToShow = dayInfo.busyMembers.slice(0, 5);
                const overflow = dayInfo.busyMembers.length - barsToShow.length;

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
                      'min-h-[54px] sm:min-h-[76px] rounded-lg border p-1 sm:p-1.5 text-left transition-colors relative flex flex-col justify-between cursor-pointer',
                      isSelected
                        ? 'border-brand-700 ring-2 ring-brand-700/40 dark:border-teal-400 dark:ring-teal-400/40'
                        : 'border-slate-300 hover:border-brand-600 dark:border-[#2c384a] dark:hover:border-teal-500',
                      viewerBusyHere && 'own-busy-pattern'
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
                      {members.length > 0 && dayInfo.busyMembers.length === 0 ? (
                        <span className="hidden sm:inline-block h-2 w-2 rounded-full bg-emerald-500" />
                      ) : null}
                    </div>

                    {viewMode === 'bars' ? (
                      <div className="space-y-0.5 sm:space-y-1 mt-1 w-full">
                        {barsToShow.map(({ member }) => {
                          const dimmed = spotlightId && spotlightId !== member.id;
                          return (
                            <div
                              key={member.id}
                              className="h-1 sm:h-1.5 rounded-full transition-opacity"
                              style={{
                                backgroundColor: member.color,
                                opacity: dimmed ? 0.2 : 0.95,
                              }}
                              title={member.name}
                            />
                          );
                        })}
                        {overflow > 0 ? (
                          <div className="text-[10px] leading-none text-slate-500 dark:text-slate-400">
                            +{overflow}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="mt-1 text-xs font-semibold">
                        <span
                          className={
                            dayInfo.busyMembers.length === 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }
                        >
                          <span className="sm:hidden">
                            {dayInfo.freeMembers.length}/{members.length}
                          </span>
                          <span className="hidden sm:inline">
                            {t('freeRatio', {
                              free: dayInfo.freeMembers.length,
                              total: members.length,
                            })}
                          </span>
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('clickDateToInspect')}
          </p>

          {/* Selected Day Detail Card */}
          <Card
            padding="sm"
            className="bg-slate-50/80 dark:bg-[#131922] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {formatDateWithDay(activeDate, lang)}
                </h3>
                <Badge tone="success">
                  {t('dayDetailFreeHeader', { n: selectedDayInfo.freeMembers.length })}
                </Badge>
                <Badge tone={selectedDayInfo.busyMembers.length > 0 ? 'warning' : 'neutral'}>
                  {t('dayDetailBusyHeader', { n: selectedDayInfo.busyMembers.length })}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={hasViewerAllDayBusyBlock ? 'secondary' : 'primary'}
                  size="sm"
                  busy={togglingBusy}
                  disabled={hasViewerAllDayBusyBlock}
                  onClick={handleMarkDayBusy}
                >
                  {t('markDayBusyBtn')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  busy={togglingBusy}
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
                <Link
                  href={`/new?date=${encodeURIComponent(activeDate)}`}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-brand-600/40 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100 dark:border-teal-600/50 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-950 transition-colors"
                >
                  <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('createEventOnDateBtn')}</span>
                </Link>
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
                    <Button type="submit" variant="primary" size="sm" busy={togglingBusy}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('saveBtn')}</span>
                    </Button>
                  </div>
                </div>
              </form>
            ) : null}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {t('dayDetailFreeHeader', { n: selectedDayInfo.freeMembers.length })}
                </div>
                {selectedDayInfo.freeMembers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('tooltipNone')}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedDayInfo.freeMembers.map((m) => (
                      <Badge key={m.id} tone="success" className="gap-1.5">
                        <UserAvatar
                          avatarUrl={m.avatarUrl}
                          name={m.name}
                          color={m.color}
                          size="xs"
                        />
                        <span>{m.name}</span>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {t('dayDetailBusyHeader', { n: selectedDayInfo.busyMembers.length })}
                </div>
                {selectedDayInfo.busyMembers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('tooltipNone')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedDayInfo.busyMembers.map(({ member, reasons }) => (
                      <div
                        key={member.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-[#242e3d] dark:bg-[#161d27]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: member.color }}
                          />
                          <UserAvatar
                            avatarUrl={member.avatarUrl}
                            name={member.name}
                            color={member.color}
                            size="xs"
                          />
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {member.name}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 text-slate-600 dark:text-slate-300">
                          {reasons.map((r, idx) =>
                            r.source === 'confirmedEvent' && r.eventId ? (
                              <Link
                                key={`${member.id}-${idx}`}
                                href={`/e/${r.eventId}`}
                                className="inline-flex items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-800 hover:bg-brand-100 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-950 transition-colors"
                              >
                                <span>{r.text}</span>
                              </Link>
                            ) : (
                              <span
                                key={`${member.id}-${idx}`}
                                className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-[#1d2634]"
                              >
                                <span>{r.text}</span>
                                {member.id === viewerId && r.blockId ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBlock(r.blockId!)}
                                    aria-label={t('deleteBtn')}
                                    className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                                  >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                ) : null}
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>
        </>
      )}
    </Panel>
  );
}
