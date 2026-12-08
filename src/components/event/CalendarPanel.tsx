'use client';

import React, { useEffect, useRef, useState } from 'react';
import { getParticipantCellInfo, getUnitBusyDetails } from '@/lib/consensus';
import {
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
import type { ConsensusMatch, EventDTO, Lang, ParticipantDTO, ViewMode } from '@/lib/types';

interface CalendarPanelProps {
  event: EventDTO;
  participants: ParticipantDTO[];
  activeUser: ParticipantDTO | null;
  viewMode: ViewMode;
  spotlightId: string | null;
  previewMatch: ConsensusMatch | null;
  lang: Lang;
  isDragging: boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onSetViewMode: (mode: ViewMode) => void;
  onClearSpotlight: () => void;
  onCellDragStart: (key: string) => void;
  onCellDragMove: (key: string) => void;
  onRequireJoin: () => void;
}

function getHeatmapCellStyle(busyCount: number, respondedCount: number): string {
  if (respondedCount === 0) return 'var(--content)';
  if (busyCount === 0) return 'color-mix(in srgb, var(--success) 20%, var(--card))';
  const ratio = busyCount / respondedCount;
  if (ratio <= 0.34) return 'color-mix(in srgb, var(--warning) 20%, var(--card))';
  if (ratio <= 0.67) return 'color-mix(in srgb, var(--warning) 42%, var(--card))';
  return 'color-mix(in srgb, var(--error) 38%, var(--card))';
}

export function CalendarPanel({
  event,
  participants,
  activeUser,
  viewMode,
  spotlightId,
  previewMatch,
  lang,
  isDragging,
  t,
  onSetViewMode,
  onClearSpotlight,
  onCellDragStart,
  onCellDragMove,
  onRequireJoin,
}: CalendarPanelProps) {
  const [touchMode, setTouchMode] = useState<'paint' | 'inspect'>('paint');
  const [inspectedCellKey, setInspectedCellKey] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ key: string; x: number; y: number } | null>(null);
  const lastTouchKeyRef = useRef<string | null>(null);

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
    e.preventDefault();
    if (!activeUser) {
      onRequireJoin();
      return;
    }
    onCellDragStart(key);
  };

  const handleCellMouseEnter = (e: React.MouseEvent, key: string) => {
    if (isDragging) {
      onCellDragMove(key);
      return;
    }
    setHoverInfo({ key, x: e.clientX, y: e.clientY });
  };

  const handleCellMouseMove = (e: React.MouseEvent, key: string) => {
    if (!isDragging) {
      setHoverInfo({ key, x: e.clientX, y: e.clientY });
    }
  };

  const handleCellTouchStart = (e: React.TouchEvent, key: string) => {
    if (touchMode === 'inspect') {
      e.preventDefault();
      setInspectedCellKey(key);
      return;
    }
    if (!activeUser) {
      e.preventDefault();
      onRequireJoin();
      return;
    }
    e.preventDefault();
    lastTouchKeyRef.current = key;
    onCellDragStart(key);
  };

  const handleGridTouchMove = (e: React.TouchEvent) => {
    if (!isDragging || touchMode !== 'paint' || e.touches.length === 0) return;
    e.preventDefault();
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
        : `${formatDateWithDay(dateStr, lang)} · ${formatMinutes(minute ?? 0)}–${formatMinutes((minute ?? 0) + 30)}`;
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
            <div key={d} className="py-1 text-center text-xs font-semibold text-[var(--muted-foreground)]">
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
                  className="min-h-[54px] sm:min-h-[82px] rounded-lg border border-[var(--card-border)] bg-[var(--content)] opacity-40 p-1 sm:p-1.5 text-xs text-[var(--muted-foreground)]"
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

            const cellBg =
              viewMode === 'heatmap' ? getHeatmapCellStyle(details.busyList.length, details.respondedCount) : 'var(--card)';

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
                className={`min-h-[54px] sm:min-h-[82px] rounded-lg border border-[var(--border)] p-1 sm:p-1.5 cursor-pointer transition-colors relative flex flex-col justify-between hover:border-[var(--link)] ${patternClass}`}
                style={{
                  backgroundColor: cellBg,
                  outline: outline || undefined,
                  outlineOffset: outline ? '-2px' : undefined,
                }}
              >
                <div className="flex items-center justify-between gap-0.5">
                  <span className="text-xs font-semibold text-[var(--foreground)] leading-tight">
                    <span className="hidden sm:inline">{monthLabel}</span>
                    {dayNum}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {activeInfo?.activeRule && (
                      <span className="px-0.5 rounded text-xs leading-none font-medium border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)]">
                        ↻
                      </span>
                    )}
                    {activeInfo?.exceptedRule && !activeInfo.isManual && (
                      <span className="hidden sm:inline px-1 rounded text-xs font-medium border border-[var(--success)] text-[var(--success)] bg-[var(--card)]">
                        Exc
                      </span>
                    )}
                    {activeInfo?.isManual && activeUser && (
                      <span
                        className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full border border-[var(--foreground)]"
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
                      <div className="text-xs text-[var(--muted-foreground)] leading-none">
                        {t('moreCount', { n: overflow })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-1 sm:mt-2 flex items-center justify-between text-xs">
                    <span className={`font-medium ${details.busyList.length === 0 ? 'text-[var(--success)]' : 'text-[var(--foreground)]'}`}>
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
    for (let m = event.dayStartMin; m < event.dayEndMin; m += 30) slotMinutes.push(m);
    const dayNames = getDayNames(lang);

    const colTemplate = `52px repeat(${dates.length}, minmax(68px, 1fr))`;
    const minTableWidth = 52 + dates.length * 68;

    return (
      <div
        className={`overflow-x-auto ${isDragging ? 'drag-none' : ''}`}
        onMouseLeave={() => setHoverInfo(null)}
        onTouchMove={handleGridTouchMove}
      >
        <div className="rounded-lg border border-[var(--card-border)] overflow-hidden" style={{ minWidth: `${minTableWidth}px` }}>
          <div className="grid bg-[var(--content)] border-b border-[var(--border)]" style={{ gridTemplateColumns: colTemplate }}>
            <div className="sticky left-0 z-10 bg-[var(--content)] px-1.5 py-2 text-xs text-[var(--muted-foreground)] font-medium text-right">
              {t('timeCorner')}
            </div>
            {dates.map((d) => {
              const wd = dayNames[getWeekdayMon0(d)];
              const short = formatShortDate(d, lang);
              return (
                <div key={d} className="px-1 py-1.5 sm:py-2 text-center border-l border-[var(--card-border)]">
                  <div className="text-xs font-semibold text-[var(--foreground)]">{wd}</div>
                  <div className="text-xs text-[var(--muted-foreground)]">{short}</div>
                </div>
              );
            })}
          </div>

          <div>
            {slotMinutes.map((minute) => {
              const isHour = minute % 60 === 0;
              const timeLabel = isHour ? formatMinutes(minute) : '';
              return (
                <div key={minute} className="grid" style={{ gridTemplateColumns: colTemplate }}>
                  <div
                    className={`sticky left-0 z-10 bg-[var(--card)] pr-1.5 text-right text-xs text-[var(--muted-foreground)] h-6 flex items-start justify-end -mt-1.5 pt-0.5 border-t ${
                      isHour ? 'border-[var(--border)] font-medium text-[var(--foreground)]' : 'border-transparent'
                    }`}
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
                        className={`h-6 border-l border-t ${
                          isHour ? 'border-t-[var(--border)]' : 'border-t-[var(--card-border)]'
                        } border-l-[var(--card-border)] relative cursor-crosshair hover:brightness-110 ${ownCls}`}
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
                            className={`w-full h-full flex items-center justify-center text-xs ${
                              details.busyList.length === 0 ? 'text-[var(--success)] font-medium' : 'text-[var(--foreground)]'
                            }`}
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
                          <span className="absolute top-0.5 right-0.5 text-xs leading-none font-bold text-[var(--success)]">
                            •
                          </span>
                        )}
                        {!activeInfo?.activeRule && activeInfo?.isManual && activeUser && (
                          <span
                            className="absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-sm border border-[var(--foreground)]"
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
    <div className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-3 sm:p-3.5 space-y-3 relative">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--card-border)]">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              {event.mode === 'dateOnly' ? t('monthCalendarTitle') : t('weeklyGridTitle')}
            </h2>
            {spotlightUser && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs border border-[var(--border)] bg-[var(--content)]">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: spotlightUser.color }} />
                {t('spotlighting')} <strong>{spotlightUser.name}</strong>
                <button
                  type="button"
                  onClick={onClearSpotlight}
                  className="ml-0.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
                >
                  ×
                </button>
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--muted-foreground)]">
            <span className="lg:hidden">{touchMode === 'inspect' ? t('calendarInspectHint') : t('calendarHint')}</span>
            <span className="hidden lg:inline">{t('calendarHint')}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex lg:hidden rounded-md border border-[var(--border)] bg-[var(--content)] p-0.5">
            <button
              type="button"
              onClick={() => {
                setTouchMode('paint');
                setInspectedCellKey(null);
              }}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                touchMode === 'paint'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--muted-foreground)] tab-soft-blue'
              }`}
            >
              {t('mobilePaintMode')}
            </button>
            <button
              type="button"
              onClick={() => setTouchMode('inspect')}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                touchMode === 'inspect'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--muted-foreground)] tab-soft-blue'
              }`}
            >
              {t('mobileInspectMode')}
            </button>
          </div>

          {isOver8 && (
            <span
              className="px-2 py-0.5 rounded text-xs font-medium border border-[var(--warning)] text-[var(--warning)]"
              style={{ background: 'color-mix(in srgb, var(--warning) 12%, transparent)' }}
            >
              {t('autoOver8')}
            </span>
          )}

          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--content)] p-0.5">
            <button
              type="button"
              onClick={() => onSetViewMode('bars')}
              className={`px-2 sm:px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                viewMode === 'bars'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--muted-foreground)] tab-soft-blue'
              }`}
            >
              {t('coloredBars')}
            </button>
            <button
              type="button"
              onClick={() => onSetViewMode('heatmap')}
              className={`px-2 sm:px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                viewMode === 'heatmap'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--muted-foreground)] tab-soft-blue'
              }`}
            >
              {t('heatmap')}
            </button>
          </div>
        </div>
      </div>

      {event.mode === 'dateOnly' ? renderDateOnlyGrid() : renderTimeSlotGrid()}

      {touchMode === 'inspect' && !inspectedData && (
        <div className="lg:hidden rounded-lg border border-[var(--border)] bg-[var(--content)] p-2.5 text-xs text-[var(--muted-foreground)]">
          {t('inspectPromptBanner')}
        </div>
      )}

      {inspectedData && (
        <div className="lg:hidden rounded-lg border border-[var(--link)] bg-[var(--content)] p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--card-border)] pb-1.5">
            <span className="font-semibold text-[var(--foreground)]">{inspectedData.headerText}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTouchMode('paint');
                  setInspectedCellKey(null);
                }}
                className="text-xs text-[var(--link)] hover:underline cursor-pointer"
              >
                {t('switchToPaintLink')}
              </button>
              <button
                type="button"
                onClick={() => setInspectedCellKey(null)}
                className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] font-bold px-1 cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>
          <div className="text-xs text-[var(--muted-foreground)]">
            <span className="font-medium text-[var(--success)]">
              {t('tooltipFreeHeader', {
                free: inspectedData.details.freeList.length,
                total: inspectedData.details.respondedCount,
              })}
            </span>{' '}
            <span>{inspectedData.freeText}</span>
          </div>
          <div>
            <div className="text-xs font-medium text-[var(--warning)]">
              {t('tooltipBusyHeader', { n: inspectedData.details.busyList.length })}
            </div>
            {inspectedData.details.busyList.length === 0 ? (
              <div className="text-xs text-[var(--success)] font-medium mt-1">
                {t('tooltipAllFree', { n: inspectedData.details.respondedCount })}
              </div>
            ) : (
              <div className="space-y-1 mt-1">
                {inspectedData.details.busyList.map(({ participant, reasons }) => (
                  <div key={participant.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: participant.color }} />
                      <span className="truncate text-[var(--foreground)]">{participant.name}</span>
                    </span>
                    <span className="text-[var(--muted-foreground)] shrink-0">{[...new Set(reasons)].join(', ')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2.5 border-t border-[var(--card-border)] text-xs">
        {viewMode === 'bars' ? (
          responded.slice(0, 10).map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: p.color }} />
              {p.name}
            </span>
          ))
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
              <span
                className="w-3 h-3 rounded border border-[var(--success)]"
                style={{ backgroundColor: 'color-mix(in srgb, var(--success) 20%, var(--card))' }}
              />
              {t('legendAllFree')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
              <span
                className="w-3 h-3 rounded border border-[var(--warning)]"
                style={{ backgroundColor: 'color-mix(in srgb, var(--warning) 28%, var(--card))' }}
              />
              {t('legendPartialBusy')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
              <span
                className="w-3 h-3 rounded border border-[var(--error)]"
                style={{ backgroundColor: 'color-mix(in srgb, var(--error) 38%, var(--card))' }}
              />
              {t('legendMostBusy')}
            </span>
          </>
        )}
      </div>

      {hoverInfo && tooltipData && typeof window !== 'undefined' && (
        <div
          className="hidden lg:block fixed z-50 pointer-events-none w-64 rounded-lg bg-[var(--card)] border border-[var(--border)] p-2.5 text-xs space-y-1.5"
          style={{
            left: `${Math.min(window.innerWidth - 270, hoverInfo.x + 14)}px`,
            top: `${Math.min(window.innerHeight - 210, hoverInfo.y + 14)}px`,
          }}
        >
          <div className="font-semibold text-[var(--foreground)] border-b border-[var(--card-border)] pb-1">
            {tooltipData.headerText}
          </div>
          <div className="text-xs text-[var(--muted-foreground)]">
            <span className="font-medium text-[var(--success)]">
              {t('tooltipFreeHeader', {
                free: tooltipData.details.freeList.length,
                total: tooltipData.details.respondedCount,
              })}
            </span>{' '}
            <span>{tooltipData.freeText}</span>
          </div>
          <div>
            <div className="text-xs font-medium text-[var(--warning)]">
              {t('tooltipBusyHeader', { n: tooltipData.details.busyList.length })}
            </div>
            {tooltipData.details.busyList.length === 0 ? (
              <div className="text-xs text-[var(--success)] font-medium mt-1">
                {t('tooltipAllFree', { n: tooltipData.details.respondedCount })}
              </div>
            ) : (
              <div className="space-y-1 mt-1">
                {tooltipData.details.busyList.map(({ participant, reasons }) => (
                  <div key={participant.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: participant.color }} />
                      <span className="truncate text-[var(--foreground)]">{participant.name}</span>
                    </span>
                    <span className="text-[var(--muted-foreground)] shrink-0">{[...new Set(reasons)].join(', ')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="pt-1 border-t border-[var(--card-border)] text-xs text-[var(--muted-foreground)]">
            {tooltipHint}
          </div>
        </div>
      )}
    </div>
  );
}
