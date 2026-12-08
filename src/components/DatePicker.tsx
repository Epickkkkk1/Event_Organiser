'use client';

import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  addDays,
  formatDeadline,
  formatShortDate,
  getCompactDayNames,
  getMonthNames,
  getTodayDateStr,
  getWeekdayMon0,
} from '@/lib/dates';
import type { Lang } from '@/lib/types';

interface BaseCalendarProps {
  min?: string;
  max?: string;
  selectedDate: string;
  lang: Lang;
  onSelectDate: (dateStr: string) => void;
}

function CalendarGrid({ min, max, selectedDate, lang, onSelectDate }: BaseCalendarProps) {
  const today = getTodayDateStr();
  const initialRef = selectedDate || (max && today > max ? max : min && today < min ? min : today);
  const [initY, initM] = initialRef.split('-').map(Number);
  const [viewYear, setViewYear] = useState(initY || 2026);
  const [viewMonth, setViewMonth] = useState((initM || 1) - 1);

  useEffect(() => {
    const target = selectedDate || (max && today > max ? max : min && today < min ? min : today);
    if (!target || !/^\d{4}-\d{2}-\d{2}$/.test(target)) return;
    const [y, m] = target.split('-').map(Number);
    setViewYear(y);
    setViewMonth(m - 1);
  }, [selectedDate]);

  const monthNames = getMonthNames(lang);
  const compactDays = getCompactDayNames(lang);

  const firstOfMonth = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-01`;
  const startWd = getWeekdayMon0(firstOfMonth);
  const gridStart = addDays(firstOfMonth, -startWd);
  const cells: string[] = [];
  for (let i = 0; i < 42; i++) {
    cells.push(addDays(gridStart, i));
  }

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const headerTitle =
    lang === 'zh' ? `${viewYear}年 ${monthNames[viewMonth]}` : `${monthNames[viewMonth]} ${viewYear}`;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={prevMonth}
          aria-label="Previous month"
          className="p-1 rounded border border-[var(--border)] bg-[var(--content)] hover-soft-blue text-[var(--foreground)] cursor-pointer transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <span className="text-xs font-semibold text-[var(--foreground)]">{headerTitle}</span>
        <button
          type="button"
          onClick={nextMonth}
          aria-label="Next month"
          className="p-1 rounded border border-[var(--border)] bg-[var(--content)] hover-soft-blue text-[var(--foreground)] cursor-pointer transition-colors"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {compactDays.map((d, idx) => (
          <div key={idx} className="text-center text-xs font-semibold text-[var(--muted-foreground)] py-0.5">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((dateStr) => {
          const [cy, cm, cd] = dateStr.split('-').map(Number);
          const inCurrentMonth = cy === viewYear && cm - 1 === viewMonth;
          const isDisabled = (min && dateStr < min) || (max && dateStr > max) ? true : false;
          const isSelected = dateStr === selectedDate;
          const isToday = dateStr === today;

          return (
            <button
              key={dateStr}
              type="button"
              disabled={isDisabled}
              onClick={() => onSelectDate(dateStr)}
              className={`h-7 rounded text-xs font-medium transition-colors ${
                isDisabled
                  ? 'opacity-25 cursor-not-allowed text-[var(--muted-foreground)]'
                  : isSelected
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)] cursor-pointer'
                  : inCurrentMonth
                  ? 'text-[var(--foreground)] hover-soft-blue cursor-pointer'
                  : 'text-[var(--muted-foreground)] opacity-55 hover-soft-blue cursor-pointer'
              }`}
              style={
                isToday && !isSelected && !isDisabled
                  ? { boxShadow: 'inset 0 0 0 1px var(--link)' }
                  : undefined
              }
            >
              {cd}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
}

function computePopoverPosition(triggerEl: HTMLElement, estHeight: number): PopoverPos {
  const rect = triggerEl.getBoundingClientRect();
  const width = 276;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const spaceBelow = window.innerHeight - rect.bottom;
  if (spaceBelow >= estHeight + 8 || spaceBelow >= rect.top) {
    return { left, top: rect.bottom + 6 };
  }
  return { left, bottom: window.innerHeight - rect.top + 6 };
}

interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  lang: Lang;
  compact?: boolean;
  ariaLabel?: string;
}

export function DatePicker({ value, onChange, min, max, lang, compact = false, ariaLabel }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ left: 0, top: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const toggleOpen = () => {
    if (!open && triggerRef.current) {
      setPos(computePopoverPosition(triggerRef.current, 280));
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const displayLabel = value
    ? formatShortDate(value, lang, !compact)
    : lang === 'zh'
    ? '選擇日期'
    : 'Select date';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        onClick={toggleOpen}
        className={`w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] hover-soft-blue ${
          compact ? 'px-2 py-1' : 'px-3 py-2'
        } text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer`}
      >
        <span className={`truncate ${value ? 'text-[var(--foreground)]' : 'text-[var(--muted-foreground)]'}`}>
          {displayLabel}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0 text-[var(--muted-foreground)]">
          <Calendar className="w-3.5 h-3.5" />
          <ChevronDown className="w-3 h-3" />
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            className="fixed z-[100] w-[276px] rounded-xl border border-[var(--border)] bg-[var(--card)] p-3"
            style={{
              left: `${pos.left}px`,
              top: pos.top !== undefined ? `${pos.top}px` : undefined,
              bottom: pos.bottom !== undefined ? `${pos.bottom}px` : undefined,
            }}
          >
            <CalendarGrid
              min={min}
              max={max}
              selectedDate={value}
              lang={lang}
              onSelectDate={(d) => {
                onChange(d);
                setOpen(false);
              }}
            />
          </div>,
          document.body
        )}
    </>
  );
}

interface DateTimePickerProps {
  value: string;
  onChange: (value: string) => void;
  max?: string;
  lang: Lang;
  ariaLabel?: string;
}

const MINUTE_OPTIONS = ['00', '15', '30', '45', '59'];

export function DateTimePicker({ value, onChange, max, lang, ariaLabel }: DateTimePickerProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ left: 0, top: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const maxDate = max ? max.slice(0, 10) : undefined;
  const datePart = value ? value.slice(0, 10) : '';
  const timePart = value && value.includes('T') ? value.slice(11, 16) : '23:59';
  const [hourStr, minStr] = timePart.split(':');

  const toggleOpen = () => {
    if (!open && triggerRef.current) {
      setPos(computePopoverPosition(triggerRef.current, 345));
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const fallbackDate = () => {
    const today = getTodayDateStr();
    if (maxDate && today > maxDate) return maxDate;
    return today;
  };

  const handleDateSelect = (d: string) => {
    onChange(`${d}T${hourStr || '23'}:${minStr || '59'}`);
  };

  const handleTimeChange = (nextHour: string, nextMin: string) => {
    const targetDate = datePart || fallbackDate();
    onChange(`${targetDate}T${nextHour}:${nextMin}`);
  };

  const displayText = value
    ? formatDeadline(value, lang)
    : lang === 'zh'
    ? '選擇日期與時間'
    : 'Select date & time';

  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const mins = MINUTE_OPTIONS.includes(minStr) ? MINUTE_OPTIONS : [...MINUTE_OPTIONS, minStr].sort();

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        onClick={toggleOpen}
        className="w-full rounded-lg border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] hover-soft-blue px-3 py-2 text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer"
      >
        <span className={`truncate ${value ? 'text-[var(--foreground)]' : 'text-[var(--muted-foreground)]'}`}>
          {displayText}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0 text-[var(--muted-foreground)]">
          <Calendar className="w-3.5 h-3.5" />
          <ChevronDown className="w-3 h-3" />
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            className="fixed z-[100] w-[276px] rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 space-y-2.5"
            style={{
              left: `${pos.left}px`,
              top: pos.top !== undefined ? `${pos.top}px` : undefined,
              bottom: pos.bottom !== undefined ? `${pos.bottom}px` : undefined,
            }}
          >
            <CalendarGrid
              max={maxDate}
              selectedDate={datePart}
              lang={lang}
              onSelectDate={handleDateSelect}
            />

            <div className="pt-2 border-t border-[var(--card-border)] flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--muted-foreground)] font-medium">{lang === 'zh' ? '時間' : 'Time'}</span>
              <div className="flex items-center gap-1">
                <select
                  value={hourStr || '23'}
                  onChange={(e) => handleTimeChange(e.target.value, minStr || '59')}
                  className="rounded border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2 py-1 text-xs"
                >
                  {hours.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <span className="text-[var(--muted-foreground)]">:</span>
                <select
                  value={minStr || '59'}
                  onChange={(e) => handleTimeChange(hourStr || '23', e.target.value)}
                  className="rounded border border-[var(--border)] bg-[var(--content)] text-[var(--foreground)] px-2 py-1 text-xs"
                >
                  {mins.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--card-border)] text-xs">
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="px-2.5 py-1 rounded border border-[var(--border)] hover-soft-blue text-[var(--muted-foreground)] transition-colors cursor-pointer"
              >
                {lang === 'zh' ? '清除' : 'Clear'}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-3 py-1 rounded bg-[var(--primary)] text-[var(--primary-foreground)] font-medium hover:opacity-90 cursor-pointer"
              >
                {lang === 'zh' ? '完成' : 'Done'}
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
