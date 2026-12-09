'use client';

import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/components/ui';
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
  }, [selectedDate, min, max, today]);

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
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={prevMonth}
          aria-label="Previous month"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-600 hover:bg-brand-50 hover:text-brand-800 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-200 dark:hover:bg-teal-950/60 dark:hover:text-teal-300 cursor-pointer transition-colors"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{headerTitle}</span>
        <button
          type="button"
          onClick={nextMonth}
          aria-label="Next month"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-600 hover:bg-brand-50 hover:text-brand-800 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-200 dark:hover:bg-teal-950/60 dark:hover:text-teal-300 cursor-pointer transition-colors"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {compactDays.map((d, idx) => (
          <div
            key={idx}
            className="py-0.5 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400"
          >
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((dateStr) => {
          const [cy, cm, cd] = dateStr.split('-').map(Number);
          const inCurrentMonth = cy === viewYear && cm - 1 === viewMonth;
          const isDisabled = Boolean((min && dateStr < min) || (max && dateStr > max));
          const isSelected = dateStr === selectedDate;
          const isToday = dateStr === today;

          return (
            <button
              key={dateStr}
              type="button"
              disabled={isDisabled}
              onClick={() => onSelectDate(dateStr)}
              className={cx(
                'h-8 rounded-lg text-xs font-medium transition-colors',
                isDisabled
                  ? 'cursor-not-allowed text-slate-300 dark:text-slate-600'
                  : isSelected
                  ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600 cursor-pointer'
                  : inCurrentMonth
                  ? 'text-slate-800 hover:bg-brand-50 hover:text-brand-800 dark:text-slate-100 dark:hover:bg-teal-950/60 dark:hover:text-teal-200 cursor-pointer'
                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#1d2634] dark:hover:text-slate-300 cursor-pointer',
                isToday &&
                  !isSelected &&
                  !isDisabled &&
                  'ring-1 ring-inset ring-brand-600 dark:ring-teal-400'
              )}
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
  const width = 284;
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
  placeholder?: string;
  clearable?: boolean;
}

export function DatePicker({
  value,
  onChange,
  min,
  max,
  lang,
  compact = false,
  ariaLabel,
  placeholder,
  clearable = false,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPos>({ left: 0, top: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const toggleOpen = () => {
    if (!open && triggerRef.current) {
      setPos(computePopoverPosition(triggerRef.current, 300));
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
    : placeholder || (lang === 'zh' ? '選擇日期' : 'Select date');

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={toggleOpen}
        className={cx(
          'w-full rounded-lg border border-slate-300 bg-white text-slate-900 hover:border-brand-600 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:hover:border-teal-500 flex items-center justify-between gap-2 transition-colors cursor-pointer',
          compact ? 'px-2.5 py-1.5 text-xs' : 'min-h-[42px] px-3 py-2 text-sm'
        )}
      >
        <span
          className={cx(
            'truncate',
            value ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'
          )}
        >
          {displayLabel}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0 text-slate-400 dark:text-slate-500">
          <Calendar className="h-4 w-4" aria-hidden="true" />
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            className="fixed z-[100] w-[284px] rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg dark:border-[#242e3d] dark:bg-[#161d27]"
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
            {clearable && value ? (
              <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-[#242e3d] flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className="text-xs font-medium text-slate-600 hover:text-red-600 dark:text-slate-300 dark:hover:text-red-400 px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-[#1f2937] transition-colors cursor-pointer"
                >
                  {lang === 'zh' ? '清除日期' : 'Clear date'}
                </button>
              </div>
            ) : null}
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
      setPos(computePopoverPosition(triggerRef.current, 370));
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
        aria-expanded={open}
        onClick={toggleOpen}
        className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 hover:border-brand-600 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:hover:border-teal-500 flex items-center justify-between gap-2 transition-colors cursor-pointer"
      >
        <span
          className={cx(
            'truncate',
            value ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'
          )}
        >
          {displayText}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0 text-slate-400 dark:text-slate-500">
          <Calendar className="h-4 w-4" aria-hidden="true" />
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            className="fixed z-[100] w-[284px] rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg space-y-3 dark:border-[#242e3d] dark:bg-[#161d27]"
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

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs dark:border-[#242e3d]">
              <span className="font-medium text-slate-600 dark:text-slate-400">
                {lang === 'zh' ? '時間' : 'Time'}
              </span>
              <div className="flex items-center gap-1">
                <select
                  value={hourStr || '23'}
                  onChange={(e) => handleTimeChange(e.target.value, minStr || '59')}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100"
                >
                  {hours.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <span className="text-slate-400">:</span>
                <select
                  value={minStr || '59'}
                  onChange={(e) => handleTimeChange(hourStr || '23', e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100"
                >
                  {mins.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs dark:border-[#242e3d]">
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-300 dark:hover:bg-[#1d2634] transition-colors cursor-pointer"
              >
                {lang === 'zh' ? '清除' : 'Clear'}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg bg-brand-700 px-3.5 py-1.5 font-medium text-white hover:bg-brand-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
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
