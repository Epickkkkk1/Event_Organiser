import type { EventMode, Lang } from './types';

export const HKT_TIMEZONE = 'Asia/Hong_Kong';
export const HKT_OFFSET_MINUTES = 8 * 60;
export const HKT_OFFSET_MS = HKT_OFFSET_MINUTES * 60 * 1000;
export const SLOT_STEP_MIN = 15;

export const MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES_ZH = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
export const DAY_NAMES_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_NAMES_ZH = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];
export const DAY_NAMES_COMPACT_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export const DAY_NAMES_COMPACT_ZH = ['一', '二', '三', '四', '五', '六', '日'];

export function getMonthNames(lang: Lang): string[] {
  return lang === 'zh' ? MONTH_NAMES_ZH : MONTH_NAMES_EN;
}

export function getDayNames(lang: Lang): string[] {
  return lang === 'zh' ? DAY_NAMES_ZH : DAY_NAMES_EN;
}

export function getCompactDayNames(lang: Lang): string[] {
  return lang === 'zh' ? DAY_NAMES_COMPACT_ZH : DAY_NAMES_COMPACT_EN;
}

export function parseDateMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function parseHktDateTimeMs(dateStr: string, minOfDay = 0): number {
  return parseDateMs(dateStr) + minOfDay * 60_000 - HKT_OFFSET_MS;
}

export function formatDateStr(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: string, offset: number): string {
  return formatDateStr(parseDateMs(dateStr) + offset * 86400000);
}

export function diffDays(startStr: string, endStr: string): number {
  return Math.round((parseDateMs(endStr) - parseDateMs(startStr)) / 86400000);
}

export function getWeekdayMon0(dateStr: string): number {
  const utcDay = new Date(parseDateMs(dateStr)).getUTCDay();
  return (utcDay + 6) % 7;
}

export function getDateRangeArray(startStr: string, endStr: string): string[] {
  const total = diffDays(startStr, endStr);
  if (total < 0) return [];
  const out: string[] = [];
  for (let i = 0; i <= total; i++) {
    out.push(addDays(startStr, i));
  }
  return out;
}

export function formatShortDate(dateStr: string, lang: Lang, includeYear = false): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const months = getMonthNames(lang);
  if (lang === 'zh') {
    return includeYear ? `${y}年${m}月${d}日` : `${m}月${d}日`;
  }
  return includeYear ? `${months[m - 1]} ${d}, ${y}` : `${months[m - 1]} ${d}`;
}

export function formatDateWithDay(dateStr: string, lang: Lang): string {
  const wd = getDayNames(lang)[getWeekdayMon0(dateStr)];
  return lang === 'zh' ? `${formatShortDate(dateStr, lang)}（${wd}）` : `${wd} ${formatShortDate(dateStr, lang)}`;
}

export function formatDateSpan(startStr: string, endStr: string, lang: Lang, includeYear = false): string {
  if (startStr === endStr) return formatShortDate(startStr, lang, includeYear);
  const [sy, sm, sd] = startStr.split('-').map(Number);
  const [ey, em, ed] = endStr.split('-').map(Number);
  if (lang === 'zh') {
    if (sy === ey && sm === em) {
      return includeYear ? `${sy}年${sm}月${sd}日 – ${ed}日` : `${sm}月${sd}日 – ${ed}日`;
    }
    if (sy === ey) {
      return includeYear ? `${sy}年${sm}月${sd}日 – ${em}月${ed}日` : `${sm}月${sd}日 – ${em}月${ed}日`;
    }
    return `${formatShortDate(startStr, lang, true)} – ${formatShortDate(endStr, lang, true)}`;
  }
  const months = getMonthNames(lang);
  if (sy === ey && sm === em) {
    return includeYear ? `${months[sm - 1]} ${sd} – ${ed}, ${sy}` : `${months[sm - 1]} ${sd} – ${ed}`;
  }
  if (sy === ey) {
    return includeYear
      ? `${months[sm - 1]} ${sd} – ${months[em - 1]} ${ed}, ${sy}`
      : `${months[sm - 1]} ${sd} – ${months[em - 1]} ${ed}`;
  }
  return `${formatShortDate(startStr, lang, true)} – ${formatShortDate(endStr, lang, true)}`;
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDeadline(dtStr: string, lang: Lang): string {
  if (!dtStr) return '';
  const [dPart, tPart] = dtStr.split('T');
  return `${formatShortDate(dPart, lang, true)} ${tPart || '23:59'}`;
}

export function expandSlotsRange(
  dateStr: string,
  startMin: number,
  endMin: number,
  step = SLOT_STEP_MIN
): string[] {
  const out: string[] = [];
  for (let m = startMin; m < endMin; m += step) {
    out.push(`${dateStr}|${m}`);
  }
  return out;
}

export function getCellKey(mode: EventMode, dateStr: string, minute: number | null): string {
  return mode === 'dateOnly' ? dateStr : `${dateStr}|${minute}`;
}

export function parseCellKey(mode: EventMode, key: string): { dateStr: string; minute: number | null } {
  if (mode === 'dateOnly') return { dateStr: key, minute: null };
  const [dateStr, minStr] = key.split('|');
  return { dateStr, minute: Number(minStr) };
}

export function getTodayDateStr(nowMs = Date.now()): string {
  return formatDateStr(nowMs + HKT_OFFSET_MS);
}
