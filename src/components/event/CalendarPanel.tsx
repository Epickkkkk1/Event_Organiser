'use client';

import { X } from 'lucide-react';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { Alert, Badge, Card, cx } from '@/components/ui';
import { getParticipantCellInfo, getUnitBusyDetails } from '@/lib/consensus';
import {
  SLOT_STEP_MIN,
  addDays,
  formatDateWithDay,
  formatMinutes,
  formatShortDate,
  getCompactDayNames,
  getDateRangeArray,
  getDayNames,
  getMonthNames,
  getWeekdayMon0,
  parseCellKey,
} from '@/lib/dates';
import type { ConsensusMatch, EventDTO, ParticipantDTO, ViewMode } from '@/lib/types';

interface CalendarPanelProps {
  event: EventDTO;
  participants: ParticipantDTO[];
  activeUser: ParticipantDTO | null;
  viewMode: ViewMode;
  spotlightId: string | null;
  previewMatch: ConsensusMatch | null;
  isDragging: boolean;
  onSetViewMode: (mode: ViewMode) => void;
  onClearSpotlight: () => void;
  onCellDragStart: (key: string) => void;
  onCellDragMove: (key: string) => void;
  onRequireJoin: () => void;
}

function getHeatmapCellStyle(busyCount: number, respondedCount: number): string {
  if (respondedCount === 0) return 'var(--content)';
  if (busyCount === 0) return 'color-mix(in srgb, var(--success) 18%, var(--card))';
  const ratio = busyCount / respondedCount;
  if (ratio <= 0.34) return 'color-mix(in srgb, var(--warning) 20%, var(--card))';
  if (ratio <= 0.67) return 'color-mix(in srgb, var(--warning) 40%, var(--card))';
  return 'color-mix(in srgb, var(--error) 32%, var(--card))';
}

interface CalendarHoverTooltipProps {
  hoverInfo: { key: string; x: number; y: number };
  headerText: string;
  freeHeader: string;
  freeText: string;
  busyHeader: string;
  allFreeText: string;
  busyList: { participant: ParticipantDTO; reasons: string[] }[];
  tooltipHint: string;
}

function CalendarHoverTooltip({
  hoverInfo,
  headerText,
  freeHeader,
  freeText,
  busyHeader,
  allFreeText,
  busyList,
  tooltipHint,
}: CalendarHoverTooltipProps) {
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>(() => ({
    left: hoverInfo.x + 14,
    top: hoverInfo.y + 14,
  }));

  useLayoutEffect(() => {
    if (!tooltipRef.current) return;
    const rect = tooltipRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 12;
    const left = Math.max(pad, Math.min(vw - rect.width - pad, hoverInfo.x + 14));
    const fitsBelow = hoverInfo.y + 14 + rect.height <= vh - pad;
    const top = fitsBelow
      ? hoverInfo.y + 14
      : Math.max(pad, hoverInfo.y - rect.height - 14);
    setCoords({ left, top });
  }, [hoverInfo.x, hoverInfo.y, hoverInfo.key, busyList.length]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={tooltipRef}
      className="hidden lg:block fixed z-50 pointer-events-none w-64 rounded-xl bg-white border border-slate-200 shadow-lg p-3 text-xs space-y-1.5 dark:bg-[#161d27] dark:border-[#2c384a]"
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
      }}
    >
      <div className="font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-[#242e3d] pb-1.5">
        {headerText}
      </div>
      <div className="text-xs text-slate-600 dark:text-slate-400">
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">{freeHeader}</span>{' '}
        <span className="text-slate-800 dark:text-slate-200">{freeText}</span>
      </div>
      <div>
        <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">{busyHeader}</div>
        {busyList.length === 0 ? (
          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-1">
            {allFreeText}
          </div>
        ) : (
          <div className="space-y-1 mt-1">
            {busyList.map(({ participant, reasons }) => (
              <div key={participant.id} className="flex items-center justify-between gap-3 text-xs">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: participant.color }}
                  />
                  <span className="truncate text-slate-900 dark:text-slate-100">
                    {participant.name}
                  </span>
                </span>
                <span className="text-slate-500 dark:text-slate-400 shrink-0">
                  {[...new Set(reasons)].join(', ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="pt-1.5 border-t border-slate-200 dark:border-[#242e3d] text-xs text-slate-500 dark:text-slate-400">
        {tooltipHint}
      </div>
    </div>,
    document.body
  );
}

export function CalendarPanel({
  event,
  participants,
  activeUser,
  viewMode,
  spotlightId,
  previewMatch,
  isDragging,
  onSetViewMode,
  onClearSpotlight,
  onCellDragStart,
  onCellDragMove,
  onRequireJoin,
}: CalendarPanelProps) {
  const { lang, t } = useAppPreferences();
  const [touchMode, setTouchMode] = useState<'paint' | 'inspect'>('paint');
  const [inspectedCellKey, setInspectedCellKey] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ key: string; x: number; y: number } | null>(null);
  const lastTouchKeyRef = useRef<string | null>(null);
  const lastTouchTimeRef = useRef<number>(0);
  const inspectTouchStartRef = useRef<{ key: string; x: number; y: number } | null>(null);

  useEffect(() => {
    setInspectedCellKey(null);
  }, [event.id, event.searchStart, event.searchEnd]);

  useEffect(() => {
    if (isDragging) setHoverInfo(null);
  }, [isDragging]);

  const responded = participants.filter((p) => p.status === 'responded');
  const spotlightUser = spotlightId ? participants.find((p) => p.id === spotlightId) : null;
  const isOver8 = participants.length > 8;
  const previewSet = new Set(previewMatch ? previewMatch.keys : []);
  const confirmedSet = new Set(event.status === 'confirmed' && event.confirmed ? event.confirmed.keys : []);

  const handleCellMouseDown = (e: React.MouseEvent, key: string) => {
    if (e.button !== 0) return;
    if (Date.now() - lastTouchTimeRef.current < 600) return;
    e.preventDefault();
    if (touchMode === 'inspect') {
      setInspectedCellKey(key);
      return;
    }
    if (!activeUser) {
      onRequireJoin();
      return;
    }
    onCellDragStart(key);
  };

  const handleCellMouseEnter = (e: React.MouseEvent, key: string) => {
    if (Date.now() - lastTouchTimeRef.current < 600) return;
    if (isDragging) {
      if (touchMode !== 'inspect') {
        onCellDragMove(key);
      }
      return;
    }
    setHoverInfo({ key, x: e.clientX, y: e.clientY });
  };

  const handleCellMouseMove = (e: React.MouseEvent, key: string) => {
    if (Date.now() - lastTouchTimeRef.current < 600) return;
    if (!isDragging) {
      setHoverInfo({ key, x: e.clientX, y: e.clientY });
    }
  };

  const handleCellTouchStart = (e: React.TouchEvent, key: string) => {
    lastTouchTimeRef.current = Date.now();
    if (touchMode === 'inspect') {
      const touch = e.touches[0];
      inspectTouchStartRef.current = touch
        ? { key, x: touch.clientX, y: touch.clientY }
        : { key, x: 0, y: 0 };
      return;
    }
    if (!activeUser) {
      onRequireJoin();
      return;
    }
    lastTouchKeyRef.current = key;
    onCellDragStart(key);
  };

  const handleCellTouchEnd = (e: React.TouchEvent, key: string) => {
    lastTouchTimeRef.current = Date.now();
    if (touchMode !== 'inspect') return;
    const start = inspectTouchStartRef.current;
    inspectTouchStartRef.current = null;
    if (!start || start.key !== key) return;
    const touch = e.changedTouches[0];
    if (touch) {
      const dx = Math.abs(touch.clientX - start.x);
      const dy = Math.abs(touch.clientY - start.y);
      if (dx > 12 || dy > 12) return;
    }
    setInspectedCellKey(key);
  };

  const handleGridTouchMove = (e: React.TouchEvent) => {
    if (!isDragging || touchMode !== 'paint' || e.touches.length === 0) return;
    const touch = e.touches[0];
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const cell = el?.closest('[data-cell-key]') as HTMLElement | null;
    if (cell && cell.dataset.cellKey && cell.dataset.cellKey !== lastTouchKeyRef.current) {
      lastTouchKeyRef.current = cell.dataset.cellKey;
      onCellDragMove(cell.dataset.cellKey);
    }
  };

  const renderSlotDetails = (key: string) => {
    const { dateStr, minute } = parseCellKey(event.mode, key);
    const details = getUnitBusyDetails(
      event.mode,
      participants,
      key,
      activeUser ? activeUser.id : null,
      t('busyFallback'),
      t('recurringBusyFallback')
    );
    const headerText =
      event.mode === 'dateOnly'
        ? formatDateWithDay(dateStr, lang)
        : `${formatDateWithDay(dateStr, lang)} · ${formatMinutes(minute ?? 0)}–${formatMinutes((minute ?? 0) + SLOT_STEP_MIN)}`;
    const freeText = details.freeList.length > 0 ? details.freeList.map((p) => p.name).join(', ') : t('tooltipNone');

    return { headerText, details, freeText };
  };

  const renderDateOnlyGrid = () => {
    const startWd = getWeekdayMon0(event.searchStart);
    const gridStart = addDays(event.searchStart, -startWd);
    const endWd = getWeekdayMon0(event.searchEnd);
    const gridEnd = addDays(event.searchEnd, 6 - endWd);
    const allGridDates = getDateRangeArray(gridStart, gridEnd);
    const desktopDays = getDayNames(lang);
    const compactDays = getCompactDayNames(lang);
    const monthNames = getMonthNames(lang);

    return (
      <div
        className={isDragging ? 'drag-none' : ''}
        onMouseLeave={() => setHoverInfo(null)}
        onTouchMove={handleGridTouchMove}
      >
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {desktopDays.map((d, idx) => (
            <div key={d} className="py-1 text-center text-xs font-semibold text-slate-600 dark:text-slate-400">
              <span className="sm:hidden">{compactDays[idx]}</span>
              <span className="hidden sm:inline">{d}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mt-1">
          {allGridDates.map((dateStr) => {
            const inRange = dateStr >= event.searchStart && dateStr <= event.searchEnd;
            const dayNum = Number(dateStr.split('-')[2]);
            const monthIdx = Number(dateStr.split('-')[1]) - 1;
            const monthLabel = dayNum === 1 || dateStr === gridStart ? `${monthNames[monthIdx]} ` : '';

            if (!inRange) {
              return (
                <div
                  key={dateStr}
                  className="min-h-[54px] sm:min-h-[82px] rounded-lg border border-slate-200 bg-slate-100/80 text-slate-400 opacity-60 p-1 sm:p-1.5 text-xs dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-500"
                >
                  <span className="hidden sm:inline">{monthLabel}</span>
                  {dayNum}
                </div>
              );
            }

            const details = getUnitBusyDetails(
              event.mode,
              participants,
              dateStr,
              activeUser ? activeUser.id : null,
              t('busyFallback'),
              t('recurringBusyFallback')
            );
            const activeInfo = activeUser
              ? getParticipantCellInfo(
                  event.mode,
                  activeUser,
                  dateStr,
                  activeUser.id,
                  t('busyFallback'),
                  t('recurringBusyFallback')
                )
              : null;

            const isConfirmed = confirmedSet.has(dateStr);
            const isPreview = previewSet.has(dateStr);
            const isInspected = inspectedCellKey === dateStr;

            let cellBg =
              viewMode === 'heatmap'
                ? getHeatmapCellStyle(details.busyList.length, details.respondedCount)
                : 'var(--card)';
            if (viewMode === 'bars' && activeInfo?.isBusy && activeUser) {
              cellBg = `color-mix(in srgb, ${activeUser.color} 14%, var(--card))`;
            }

            let outline = '';
            if (isConfirmed) outline = '2px solid var(--success)';
            else if (isPreview) outline = '2px solid var(--primary)';
            else if (isInspected) outline = '2px dashed var(--link)';

            const patternClass = activeInfo?.isBusy
              ? 'own-busy-pattern'
              : activeInfo?.exceptedRule
              ? 'exception-pattern'
              : '';

            const barsToShow = details.busyList.slice(0, 6);
            const overflow = details.busyList.length - barsToShow.length;

            return (
              <div
                key={dateStr}
                data-cell-key={dateStr}
                onMouseDown={(e) => handleCellMouseDown(e, dateStr)}
                onMouseEnter={(e) => handleCellMouseEnter(e, dateStr)}
                onMouseMove={(e) => handleCellMouseMove(e, dateStr)}
                onTouchStart={(e) => handleCellTouchStart(e, dateStr)}
                onTouchEnd={(e) => handleCellTouchEnd(e, dateStr)}
                className={cx(
                  'min-h-[54px] sm:min-h-[82px] rounded-lg border border-slate-300 dark:border-[#2c384a] p-1 sm:p-1.5 cursor-pointer transition-colors relative flex flex-col justify-between hover:border-brand-700 dark:hover:border-teal-400',
                  touchMode === 'paint' && 'touch-none',
                  patternClass
                )}
                style={{
                  backgroundColor: cellBg,
                  outline: outline || undefined,
                  outlineOffset: outline ? '-2px' : undefined,
                }}
              >
                <div className="flex items-center justify-between gap-0.5">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                    <span className="hidden sm:inline">{monthLabel}</span>
                    {dayNum}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {activeInfo?.activeRule && (
                      <span className="px-0.5 rounded text-[11px] leading-none font-semibold border border-slate-300 bg-slate-100 text-slate-800 dark:border-[#2c384a] dark:bg-[#1d2634] dark:text-slate-100">
                        ↻
                      </span>
                    )}
                    {activeInfo?.exceptedRule && !activeInfo.isManual && (
                      <span className="hidden sm:inline px-1 rounded text-[11px] font-semibold border border-emerald-500 text-emerald-700 bg-white dark:bg-[#161d27] dark:text-emerald-400">
                        Exc
                      </span>
                    )}
                    {activeInfo?.isManual && activeUser && (
                      <span
                        className="w-2 h-2 rounded-full border border-slate-900/40 dark:border-white/50"
                        style={{ backgroundColor: activeUser.color }}
                      />
                    )}
                  </div>
                </div>

                {viewMode === 'bars' ? (
                  <div className="space-y-0.5 sm:space-y-1 mt-0.5 sm:mt-1">
                    {barsToShow.map(({ participant }) => {
                      const dimmed = spotlightId && spotlightId !== participant.id;
                      return (
                        <div
                          key={participant.id}
                          className="h-1 sm:h-1.5 rounded-full transition-opacity"
                          style={{ backgroundColor: participant.color, opacity: dimmed ? 0.2 : 0.95 }}
                          title={participant.name}
                        />
                      );
                    })}
                    {overflow > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-none">
                        {t('moreCount', { n: overflow })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-1 sm:mt-2 flex items-center justify-between text-xs">
                    <span
                      className={cx(
                        'font-semibold',
                        details.busyList.length === 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                      )}
                    >
                      <span className="sm:hidden">
                        {details.freeList.length}/{details.respondedCount}
                      </span>
                      <span className="hidden sm:inline">
                        {t('freeRatio', { free: details.freeList.length, total: details.respondedCount })}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderTimeSlotGrid = () => {
    const dates = getDateRangeArray(event.searchStart, event.searchEnd);
    const slotMinutes: number[] = [];
    for (let m = event.dayStartMin; m < event.dayEndMin; m += SLOT_STEP_MIN) slotMinutes.push(m);
    const dayNames = getDayNames(lang);

    const colTemplate = `54px repeat(${dates.length}, minmax(68px, 1fr))`;
    const minTableWidth = 54 + dates.length * 68;

    return (
      <div
        className={cx('overflow-x-auto', isDragging && 'drag-none')}
        onMouseLeave={() => setHoverInfo(null)}
        onTouchMove={handleGridTouchMove}
      >
        <div
          className="rounded-xl border border-slate-200 dark:border-[#242e3d] overflow-hidden"
          style={{ minWidth: `${minTableWidth}px` }}
        >
          <div
            className="grid bg-slate-50 border-b border-slate-200 dark:bg-[#131922] dark:border-[#242e3d]"
            style={{ gridTemplateColumns: colTemplate }}
          >
            <div className="sticky left-0 z-10 bg-slate-50 dark:bg-[#131922] px-1.5 py-2 text-xs text-slate-500 dark:text-slate-400 font-medium text-right">
              {t('timeCorner')}
            </div>
            {dates.map((d) => {
              const wd = dayNames[getWeekdayMon0(d)];
              const short = formatShortDate(d, lang);
              return (
                <div key={d} className="px-1 py-1.5 sm:py-2 text-center border-l border-slate-200 dark:border-[#242e3d]">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{wd}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{short}</div>
                </div>
              );
            })}
          </div>

          <div>
            {slotMinutes.map((minute) => {
              const isHour = minute % 60 === 0;
              const isHalfHour = minute % 30 === 0 && !isHour;
              const timeLabel = isHour ? formatMinutes(minute) : '';
              return (
                <div key={minute} className="grid" style={{ gridTemplateColumns: colTemplate }}>
                  <div
                    className={cx(
                      'sticky left-0 z-10 bg-white dark:bg-[#161d27] pr-1.5 text-right text-[11px] h-4 flex items-start justify-end -mt-1.5 pt-0.5 border-t',
                      isHour
                        ? 'border-slate-300 dark:border-[#2c384a] font-medium text-slate-700 dark:text-slate-200'
                        : 'border-transparent text-slate-500 dark:text-slate-400'
                    )}
                  >
                    {timeLabel}
                  </div>
                  {dates.map((dateStr) => {
                    const key = `${dateStr}|${minute}`;
                    const details = getUnitBusyDetails(
                      event.mode,
                      participants,
                      key,
                      activeUser ? activeUser.id : null,
                      t('busyFallback'),
                      t('recurringBusyFallback')
                    );
                    const activeInfo = activeUser
                      ? getParticipantCellInfo(
                          event.mode,
                          activeUser,
                          key,
                          activeUser.id,
                          t('busyFallback'),
                          t('recurringBusyFallback')
                        )
                      : null;

                    const isConfirmed = confirmedSet.has(key);
                    const isPreview = previewSet.has(key);
                    const isInspected = inspectedCellKey === key;

                    let cellBg = 'var(--card)';
                    if (viewMode === 'heatmap') {
                      cellBg = getHeatmapCellStyle(details.busyList.length, details.respondedCount);
                    } else if (activeInfo?.isBusy && activeUser) {
                      cellBg = `color-mix(in srgb, ${activeUser.color} 14%, var(--card))`;
                    } else if (details.busyList.length === 0 && details.respondedCount > 0) {
                      cellBg = 'color-mix(in srgb, var(--success) 7%, var(--card))';
                    }

                    let boxShadow = '';
                    if (isConfirmed) boxShadow = 'inset 0 0 0 2px var(--success)';
                    else if (isPreview) boxShadow = 'inset 0 0 0 2px var(--primary)';
                    else if (isInspected) boxShadow = 'inset 0 0 0 2px var(--link)';

                    const ownCls = activeInfo?.isBusy
                      ? 'own-busy-pattern'
                      : activeInfo?.exceptedRule
                      ? 'exception-pattern'
                      : '';

                    const busyMap = new Map(details.busyList.map((b) => [b.participant.id, b]));

                    return (
                      <div
                        key={key}
                        data-cell-key={key}
                        onMouseDown={(e) => handleCellMouseDown(e, key)}
                        onMouseEnter={(e) => handleCellMouseEnter(e, key)}
                        onMouseMove={(e) => handleCellMouseMove(e, key)}
                        onTouchStart={(e) => handleCellTouchStart(e, key)}
                        onTouchEnd={(e) => handleCellTouchEnd(e, key)}
                        className={cx(
                          'h-4 border-l border-t border-l-slate-200 dark:border-l-[#242e3d] relative cursor-crosshair hover:ring-1 hover:ring-inset hover:ring-brand-700/60 dark:hover:ring-teal-400/60',
                          touchMode === 'paint' && 'touch-none',
                          isHour
                            ? 'border-t-slate-300 dark:border-t-[#2c384a]'
                            : isHalfHour
                            ? 'border-t-slate-200 dark:border-t-[#242e3d]'
                            : 'border-t-slate-100 dark:border-t-[#1d2634]',
                          ownCls
                        )}
                        style={{ backgroundColor: cellBg, boxShadow: boxShadow || undefined }}
                      >
                        {viewMode === 'bars' ? (
                          <div className="w-full h-full flex items-stretch gap-0.5 px-0.5 py-0.5">
                            {responded.map((p) => {
                              const isBusyHere = busyMap.has(p.id);
                              const dimmed = spotlightId && spotlightId !== p.id;
                              return (
                                <div
                                  key={p.id}
                                  className="flex-1 rounded-sm transition-opacity"
                                  style={{
                                    backgroundColor: isBusyHere ? p.color : 'transparent',
                                    opacity: isBusyHere ? (dimmed ? 0.18 : 0.92) : 0,
                                  }}
                                />
                              );
                            })}
                          </div>
                        ) : (
                          <div
                            className={cx(
                              'w-full h-full flex items-center justify-center text-xs',
                              details.busyList.length === 0
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : 'text-slate-900 dark:text-slate-100 font-medium'
                            )}
                          >
                            {details.freeList.length}/{details.respondedCount}
                          </div>
                        )}

                        {activeInfo?.activeRule && activeUser && (
                          <span
                            className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: activeUser.color }}
                          />
                        )}
                        {!activeInfo?.activeRule && activeInfo?.exceptedRule && !activeInfo.isManual && (
                          <span className="absolute top-0.5 right-0.5 text-xs leading-none font-bold text-emerald-700 dark:text-emerald-400">
                            •
                          </span>
                        )}
                        {!activeInfo?.activeRule && activeInfo?.isManual && activeUser && (
                          <span
                            className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-sm border border-slate-900/40 dark:border-white/50"
                            style={{ backgroundColor: activeUser.color }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const tooltipData = hoverInfo && !isDragging ? renderSlotDetails(hoverInfo.key) : null;
  const tooltipActiveInfo =
    hoverInfo && !isDragging && activeUser
      ? getParticipantCellInfo(
          event.mode,
          activeUser,
          hoverInfo.key,
          activeUser.id,
          t('busyFallback'),
          t('recurringBusyFallback')
        )
      : null;

  let tooltipHint = t('tooltipHintPaint');
  if (tooltipActiveInfo?.activeRule) tooltipHint = t('tooltipHintExempt');
  else if (tooltipActiveInfo?.exceptedRule && !tooltipActiveInfo.isManual) tooltipHint = t('tooltipHintRestore');
  else if (tooltipActiveInfo?.isManual) tooltipHint = t('tooltipHintErase');

  const inspectedData = inspectedCellKey ? renderSlotDetails(inspectedCellKey) : null;

  return (
    <>
      <Card padding="sm" className="space-y-3 relative">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#242e3d]">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {event.mode === 'dateOnly' ? t('monthCalendarTitle') : t('weeklyGridTitle')}
            </h2>
            {spotlightUser && (
              <Badge tone="brand" className="gap-1.5 pr-1.5">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: spotlightUser.color }} />
                <span>
                  {t('spotlighting')} <strong>{spotlightUser.name}</strong>
                </span>
                <button
                  type="button"
                  onClick={onClearSpotlight}
                  aria-label="Clear spotlight"
                  className="ml-0.5 rounded-full p-0.5 hover:bg-brand-100 dark:hover:bg-teal-900/60 cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            <span className="lg:hidden">{touchMode === 'inspect' ? t('calendarInspectHint') : t('calendarHint')}</span>
            <span className="hidden lg:inline">{t('calendarHint')}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex lg:hidden rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-[#2c384a] dark:bg-[#131922]">
            <button
              type="button"
              onClick={() => {
                setTouchMode('paint');
                setInspectedCellKey(null);
              }}
              className={cx(
                'min-h-[36px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                touchMode === 'paint'
                  ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              )}
            >
              {t('mobilePaintMode')}
            </button>
            <button
              type="button"
              onClick={() => setTouchMode('inspect')}
              className={cx(
                'min-h-[36px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                touchMode === 'inspect'
                  ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              )}
            >
              {t('mobileInspectMode')}
            </button>
          </div>

          {isOver8 && <Badge tone="warning">{t('autoOver8')}</Badge>}

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-[#2c384a] dark:bg-[#131922]">
            <button
              type="button"
              onClick={() => onSetViewMode('bars')}
              className={cx(
                'min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'bars'
                  ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              )}
            >
              {t('coloredBars')}
            </button>
            <button
              type="button"
              onClick={() => onSetViewMode('heatmap')}
              className={cx(
                'min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                viewMode === 'heatmap'
                  ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              )}
            >
              {t('heatmap')}
            </button>
          </div>
        </div>
      </div>

      {event.mode === 'dateOnly' ? renderDateOnlyGrid() : renderTimeSlotGrid()}

      {touchMode === 'inspect' && !inspectedData && (
        <Alert kind="info" className="lg:hidden">
          {t('inspectPromptBanner')}
        </Alert>
      )}

      {inspectedData && (
        <div className="lg:hidden rounded-xl border border-brand-600 bg-brand-50/40 p-3 text-xs space-y-2 dark:border-teal-700 dark:bg-[#131922]">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-[#242e3d] pb-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{inspectedData.headerText}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTouchMode('paint');
                  setInspectedCellKey(null);
                }}
                className="text-xs font-medium text-brand-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                {t('switchToPaintLink')}
              </button>
              <button
                type="button"
                onClick={() => setInspectedCellKey(null)}
                aria-label={t('cancelBtn')}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1d2634] dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {t('tooltipFreeHeader', {
                free: inspectedData.details.freeList.length,
                total: inspectedData.details.respondedCount,
              })}
            </span>{' '}
            <span className="text-slate-800 dark:text-slate-200">{inspectedData.freeText}</span>
          </div>
          <div>
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              {t('tooltipBusyHeader', { n: inspectedData.details.busyList.length })}
            </div>
            {inspectedData.details.busyList.length === 0 ? (
              <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-1">
                {t('tooltipAllFree', { n: inspectedData.details.respondedCount })}
              </div>
            ) : (
              <div className="space-y-1 mt-1">
                {inspectedData.details.busyList.map(({ participant, reasons }) => (
                  <div key={participant.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: participant.color }} />
                      <span className="truncate text-slate-900 dark:text-slate-100">{participant.name}</span>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 shrink-0">
                      {[...new Set(reasons)].join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2.5 border-t border-slate-200 dark:border-[#242e3d] text-xs">
        {viewMode === 'bars' ? (
          responded.slice(0, 10).map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: p.color }} />
              {p.name}
            </span>
          ))
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span
                className="w-3 h-3 rounded border border-emerald-500"
                style={{ backgroundColor: 'color-mix(in srgb, var(--success) 18%, var(--card))' }}
              />
              {t('legendAllFree')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span
                className="w-3 h-3 rounded border border-amber-500"
                style={{ backgroundColor: 'color-mix(in srgb, var(--warning) 28%, var(--card))' }}
              />
              {t('legendPartialBusy')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span
                className="w-3 h-3 rounded border border-red-500"
                style={{ backgroundColor: 'color-mix(in srgb, var(--error) 32%, var(--card))' }}
              />
              {t('legendMostBusy')}
            </span>
          </>
        )}
      </div>
    </Card>

    {hoverInfo && tooltipData && (
      <CalendarHoverTooltip
        hoverInfo={hoverInfo}
        headerText={tooltipData.headerText}
        freeHeader={t('tooltipFreeHeader', {
          free: tooltipData.details.freeList.length,
          total: tooltipData.details.respondedCount,
        })}
        freeText={tooltipData.freeText}
        busyHeader={t('tooltipBusyHeader', { n: tooltipData.details.busyList.length })}
        allFreeText={t('tooltipAllFree', { n: tooltipData.details.respondedCount })}
        busyList={tooltipData.details.busyList}
        tooltipHint={tooltipHint}
      />
    )}
    </>
  );
}
