import {
  SLOT_STEP_MIN,
  diffDays,
  formatDateSpan,
  formatDateWithDay,
  formatMinutes,
  getDateRangeArray,
  getWeekdayMon0,
  parseCellKey,
} from './dates';
import type {
  ConsensusMatch,
  ConsensusResult,
  DurationMode,
  EventDTO,
  EventMode,
  Lang,
  ParticipantDTO,
  RecurringRule,
  UserBusyBlockDTO,
} from './types';

export interface CellParticipantInfo {
  isBusy: boolean;
  isManual: boolean;
  activeRule: RecurringRule | null;
  exceptedRule: RecurringRule | null;
  reasons: string[];
}

export function getVisibleRuleLabel(
  rule: RecurringRule,
  ownerId: string,
  viewerId: string | null,
  busyLabel: string,
  recurringFallback: string
): string {
  if (ownerId === viewerId || rule.isPublicLabel) {
    return rule.label && rule.label.trim() ? rule.label.trim() : recurringFallback;
  }
  return busyLabel;
}

export function isDateWithinRoutinePeriod(
  rule: { startDate?: string | null; endDate?: string | null },
  dateStr: string
): boolean {
  if (rule.startDate && dateStr < rule.startDate) return false;
  if (rule.endDate && dateStr > rule.endDate) return false;
  return true;
}

export function ruleCoversCell(mode: EventMode, rule: RecurringRule, dateStr: string, minute: number | null): boolean {
  if (!rule.enabled) return false;
  const wd = getWeekdayMon0(dateStr);
  if (!rule.days.includes(wd)) return false;
  if (!isDateWithinRoutinePeriod(rule, dateStr)) return false;
  if (mode === 'dateOnly') return true;
  if (minute === null) return false;
  return minute >= rule.startMin && minute < rule.endMin;
}

export function busyBlockCoversCell(
  mode: EventMode,
  block: UserBusyBlockDTO,
  dateStr: string,
  minute: number | null
): boolean {
  if (dateStr < block.dateStart || dateStr > block.dateEnd) return false;
  if (mode === 'dateOnly') return true;
  if (block.startMin === null || block.endMin === null) return true;
  if (minute === null) return false;
  return minute >= block.startMin && minute < block.endMin;
}

export function getParticipantCellInfo(
  mode: EventMode,
  p: ParticipantDTO,
  key: string,
  viewerId: string | null,
  busyLabel: string,
  recurringFallback: string
): CellParticipantInfo {
  const { dateStr, minute } = parseCellKey(mode, key);
  const isManual = p.manualBusy.includes(key);
  let activeRule: RecurringRule | null = null;
  let exceptedRule: RecurringRule | null = null;
  let isAccountBusy = false;
  const reasons: string[] = [];

  if (isManual) reasons.push(busyLabel);

  for (const rule of p.recurringRules) {
    if (!rule.enabled) continue;
    if (ruleCoversCell(mode, rule, dateStr, minute)) {
      if (rule.exceptions.includes(key) || rule.exceptions.includes(dateStr)) {
        if (!exceptedRule) exceptedRule = rule;
      } else {
        if (!activeRule) activeRule = rule;
        reasons.push(getVisibleRuleLabel(rule, p.id, viewerId, busyLabel, recurringFallback));
      }
    }
  }

  for (const block of p.accountBusyBlocks || []) {
    if (busyBlockCoversCell(mode, block, dateStr, minute)) {
      isAccountBusy = true;
      const visibleLabel =
        p.id === viewerId || block.isPublicLabel
          ? block.label && block.label.trim()
            ? block.label.trim()
            : busyLabel
          : busyLabel;
      if (!reasons.includes(visibleLabel)) {
        reasons.push(visibleLabel);
      }
    }
  }

  const isBusy = isManual || activeRule !== null || isAccountBusy;
  return { isBusy, isManual, activeRule, exceptedRule, reasons };
}

export function getUnitBusyDetails(
  mode: EventMode,
  participants: ParticipantDTO[],
  key: string,
  viewerId: string | null,
  busyLabel: string,
  recurringFallback: string
): {
  respondedCount: number;
  busyList: { participant: ParticipantDTO; reasons: string[] }[];
  freeList: ParticipantDTO[];
} {
  const responded = participants.filter((p) => p.status === 'responded');
  const busyList: { participant: ParticipantDTO; reasons: string[] }[] = [];
  const freeList: ParticipantDTO[] = [];
  for (const p of responded) {
    const info = getParticipantCellInfo(mode, p, key, viewerId, busyLabel, recurringFallback);
    if (info.isBusy) {
      busyList.push({ participant: p, reasons: info.reasons });
    } else {
      freeList.push(p);
    }
  }
  return { respondedCount: responded.length, busyList, freeList };
}

export function summarizeManualRanges(
  mode: EventMode,
  manualBusy: string[],
  lang: Lang
): { label: string; keys: string[] }[] {
  const set = new Set(manualBusy);
  if (set.size === 0) return [];
  const results: { label: string; keys: string[] }[] = [];

  if (mode === 'dateOnly') {
    const sorted = [...set].sort();
    let runStart = sorted[0];
    let runEnd = sorted[0];
    let runKeys = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
      if (diffDays(runEnd, sorted[i]) === 1) {
        runEnd = sorted[i];
        runKeys.push(sorted[i]);
      } else {
        results.push({ label: formatDateSpan(runStart, runEnd, lang), keys: runKeys });
        runStart = sorted[i];
        runEnd = sorted[i];
        runKeys = [sorted[i]];
      }
    }
    results.push({ label: formatDateSpan(runStart, runEnd, lang), keys: runKeys });
    return results;
  }

  const byDate = new Map<string, number[]>();
  for (const k of set) {
    const { dateStr, minute } = parseCellKey('timeSlot', k);
    if (minute === null) continue;
    if (!byDate.has(dateStr)) byDate.set(dateStr, []);
    byDate.get(dateStr)!.push(minute);
  }
  const dates = [...byDate.keys()].sort();
  for (const dateStr of dates) {
    const mins = [...new Set(byDate.get(dateStr)!)].sort((a, b) => a - b);
    const has15Diff = mins.some((m, idx) => idx > 0 && m - mins[idx - 1] === SLOT_STEP_MIN);
    const has30Diff = mins.some((m, idx) => idx > 0 && m - mins[idx - 1] === 30);
    const step = !has15Diff && has30Diff && mins.every((m) => m % 30 === 0) ? 30 : SLOT_STEP_MIN;
    let rStart = mins[0];
    let rPrev = mins[0];
    let rKeys = [`${dateStr}|${mins[0]}`];
    for (let i = 1; i < mins.length; i++) {
      if (mins[i] - rPrev === step) {
        rPrev = mins[i];
        rKeys.push(`${dateStr}|${mins[i]}`);
      } else {
        results.push({
          label: `${formatDateWithDay(dateStr, lang)} · ${formatMinutes(rStart)}–${formatMinutes(rPrev + step)}`,
          keys: rKeys,
        });
        rStart = mins[i];
        rPrev = mins[i];
        rKeys = [`${dateStr}|${mins[i]}`];
      }
    }
    results.push({
      label: `${formatDateWithDay(dateStr, lang)} · ${formatMinutes(rStart)}–${formatMinutes(rPrev + step)}`,
      keys: rKeys,
    });
  }
  return results;
}

export function summarizeRuleExceptions(
  mode: EventMode,
  rule: RecurringRule,
  lang: Lang
): { dateStr: string; label: string; keys: string[] }[] {
  if (!rule.exceptions || rule.exceptions.length === 0) return [];
  const allTag = lang === 'zh' ? '全天' : 'all';
  if (mode === 'dateOnly') {
    return [...new Set(rule.exceptions)].sort().map((d) => ({
      dateStr: d,
      label: formatDateWithDay(d, lang),
      keys: [d],
    }));
  }
  const wholeDates = new Set<string>();
  const byDate = new Map<string, number[]>();
  for (const k of rule.exceptions) {
    if (!k.includes('|')) {
      wholeDates.add(k);
      continue;
    }
    const { dateStr, minute } = parseCellKey('timeSlot', k);
    if (minute === null || !Number.isFinite(minute)) continue;
    if (!byDate.has(dateStr)) byDate.set(dateStr, []);
    byDate.get(dateStr)!.push(minute);
  }
  const allDates = [...new Set([...wholeDates, ...byDate.keys()])].sort();
  const out: { dateStr: string; label: string; keys: string[] }[] = [];
  for (const dateStr of allDates) {
    if (wholeDates.has(dateStr)) {
      const slotKeys = (byDate.get(dateStr) || []).map((m) => `${dateStr}|${m}`);
      out.push({
        dateStr,
        label: `${formatDateWithDay(dateStr, lang)} (${allTag})`,
        keys: [dateStr, ...slotKeys],
      });
      continue;
    }
    const mins = [...new Set(byDate.get(dateStr)!)].sort((a, b) => a - b);
    const keys = mins.map((m) => `${dateStr}|${m}`);
    const has15Diff = mins.some((m, idx) => idx > 0 && m - mins[idx - 1] === SLOT_STEP_MIN);
    const has30Diff = mins.some((m, idx) => idx > 0 && m - mins[idx - 1] === 30);
    const step = !has15Diff && has30Diff && mins.every((m) => m % 30 === 0) ? 30 : SLOT_STEP_MIN;
    const expectedCount = Math.max(1, Math.floor((rule.endMin - rule.startMin) / step));
    if (mins.length >= expectedCount && mins[0] === rule.startMin && mins[mins.length - 1] + step === rule.endMin) {
      out.push({ dateStr, label: `${formatDateWithDay(dateStr, lang)} (${allTag})`, keys });
    } else {
      const spans: string[] = [];
      let s = mins[0];
      let p = mins[0];
      for (let i = 1; i < mins.length; i++) {
        if (mins[i] - p === step) {
          p = mins[i];
        } else {
          spans.push(`${formatMinutes(s)}–${formatMinutes(p + step)}`);
          s = mins[i];
          p = mins[i];
        }
      }
      spans.push(`${formatMinutes(s)}–${formatMinutes(p + step)}`);
      out.push({ dateStr, label: `${formatDateWithDay(dateStr, lang)} (${spans.join(', ')})`, keys });
    }
  }
  return out;
}

export function computeConsensus(
  event: EventDTO,
  participants: ParticipantDTO[],
  requiredIds: Set<string>,
  lang: Lang,
  t: (key: string, vars?: Record<string, string | number>) => string
): ConsensusResult {
  const dates = getDateRangeArray(event.searchStart, event.searchEnd);
  const responded = participants.filter((p) => p.status === 'responded');
  const pending = participants.filter((p) => p.status === 'pending');

  if (responded.length === 0 || dates.length === 0) {
    return { matches: [], respondedCount: responded.length, pendingCount: pending.length, requiredCount: requiredIds.size };
  }

  const slotMinutes: number[] = [];
  if (event.mode === 'timeSlot') {
    for (let m = event.dayStartMin; m < event.dayEndMin; m += SLOT_STEP_MIN) {
      slotMinutes.push(m);
    }
  }

  interface UnitItem {
    key: string;
    meta: { dateStr: string; minute: number | null };
    busyIds: string[];
    busyNames: string[];
    sig: string;
    freeCount: number;
    blockedByRequired: boolean;
  }

  function buildUnitsForSequence(keys: string[], metaList: { dateStr: string; minute: number | null }[]): UnitItem[] {
    return keys.map((key, idx) => {
      const busyIds: string[] = [];
      const busyNames: string[] = [];
      let blockedByRequired = false;
      for (const p of responded) {
        const info = getParticipantCellInfo(event.mode, p, key, null, 'Busy', 'Recurring busy');
        if (info.isBusy) {
          busyIds.push(p.id);
          busyNames.push(p.name);
          if (requiredIds.has(p.id)) blockedByRequired = true;
        }
      }
      return {
        key,
        meta: metaList[idx],
        busyIds,
        busyNames,
        sig: busyIds.join(','),
        freeCount: responded.length - busyIds.length,
        blockedByRequired,
      };
    });
  }

  interface RawMatch {
    _seqRef: UnitItem[];
    _lastWinStart?: number;
    startIdx: number;
    endIdx: number;
    sig: string;
    busyIds: string[];
    busyNames: string[];
    freeCount: number;
    respondedCount: number;
    units: UnitItem[];
  }

  const rawMatches: RawMatch[] = [];

  function extractFromSequence(units: UnitItem[]) {
    if (units.length === 0) return;

    if (event.durationMode === 'fixed') {
      const K =
        event.mode === 'timeSlot'
          ? Math.max(1, event.durationValue * (30 / SLOT_STEP_MIN))
          : Math.max(1, event.durationValue);
      if (units.length < K) return;
      const validWindows: {
        startIdx: number;
        endIdx: number;
        sig: string;
        busyIds: string[];
        busyNames: string[];
        freeCount: number;
      }[] = [];

      for (let i = 0; i <= units.length - K; i++) {
        const slice = units.slice(i, i + K);
        if (slice.some((u) => u.blockedByRequired)) continue;
        const busyIdSet = new Set<string>();
        for (const u of slice) {
          u.busyIds.forEach((id) => busyIdSet.add(id));
        }
        const busyIds = [...busyIdSet].sort();
        const busyNames = responded.filter((p) => busyIdSet.has(p.id)).map((p) => p.name);
        const freeCount = responded.length - busyIds.length;
        if (freeCount <= 0) continue;
        validWindows.push({
          startIdx: i,
          endIdx: i + K - 1,
          sig: busyIds.join(','),
          busyIds,
          busyNames,
          freeCount,
        });
      }

      for (let j = 0; j < validWindows.length; j++) {
        const cur = validWindows[j];
        const prev = rawMatches.length > 0 ? rawMatches[rawMatches.length - 1] : null;
        if (
          prev &&
          prev._seqRef === units &&
          prev.sig === cur.sig &&
          cur.startIdx <= prev.endIdx + 1 &&
          cur.startIdx === (prev._lastWinStart ?? -999) + 1
        ) {
          prev.endIdx = cur.endIdx;
          prev._lastWinStart = cur.startIdx;
        } else {
          rawMatches.push({
            _seqRef: units,
            _lastWinStart: cur.startIdx,
            startIdx: cur.startIdx,
            endIdx: cur.endIdx,
            sig: cur.sig,
            busyIds: cur.busyIds,
            busyNames: cur.busyNames,
            freeCount: cur.freeCount,
            respondedCount: responded.length,
            units,
          });
        }
      }
    } else {
      let i = 0;
      while (i < units.length) {
        const u = units[i];
        if (u.blockedByRequired || u.freeCount <= 0) {
          i++;
          continue;
        }
        let j = i;
        while (j + 1 < units.length && !units[j + 1].blockedByRequired && units[j + 1].sig === u.sig) {
          j++;
        }
        rawMatches.push({
          _seqRef: units,
          startIdx: i,
          endIdx: j,
          sig: u.sig,
          busyIds: u.busyIds,
          busyNames: u.busyNames,
          freeCount: u.freeCount,
          respondedCount: responded.length,
          units,
        });
        i = j + 1;
      }
    }
  }

  if (event.mode === 'dateOnly') {
    const seq = buildUnitsForSequence(
      dates,
      dates.map((d) => ({ dateStr: d, minute: null }))
    );
    extractFromSequence(seq);
  } else {
    for (const d of dates) {
      const keys = slotMinutes.map((m) => `${d}|${m}`);
      const metas = slotMinutes.map((m) => ({ dateStr: d, minute: m }));
      const seq = buildUnitsForSequence(keys, metas);
      extractFromSequence(seq);
    }
  }

  const matches: ConsensusMatch[] = rawMatches.map((m) => {
    const spanUnits = m.units.slice(m.startIdx, m.endIdx + 1);
    const keys = spanUnits.map((u) => u.key);
    const startMeta = spanUnits[0].meta;
    const endMeta = spanUnits[spanUnits.length - 1].meta;
    const id = `${keys[0]}__${keys[keys.length - 1]}`;
    let title = '';
    let subLabel = '';
    if (event.mode === 'dateOnly') {
      title = formatDateSpan(startMeta.dateStr, endMeta.dateStr, lang);
      const len = keys.length;
      subLabel =
        event.durationMode === 'fixed' && len > event.durationValue
          ? t('subFitsDays', { len, target: event.durationValue })
          : t('subDays', { len, unit: len === 1 ? t('daySingular') : t('dayPlural') });
    } else {
      const sTime = formatMinutes(startMeta.minute ?? 0);
      const eTime = formatMinutes((endMeta.minute ?? 0) + SLOT_STEP_MIN);
      title = `${formatDateWithDay(startMeta.dateStr, lang)} · ${sTime}–${eTime}`;
      const hrs = (keys.length * (SLOT_STEP_MIN / 60)).toFixed(2).replace(/\.?0+$/, '');
      const targetSlots = event.durationValue * (30 / SLOT_STEP_MIN);
      const targetHrs = (event.durationValue * 0.5).toFixed(1).replace(/\.0$/, '');
      subLabel =
        event.durationMode === 'fixed' && keys.length > targetSlots
          ? t('subFitsHours', { hrs, target: targetHrs })
          : t('subHours', { hrs });
    }
    return {
      id,
      keys,
      dateStart: startMeta.dateStr,
      dateEnd: endMeta.dateStr,
      startMin: startMeta.minute,
      endMin: endMeta.minute !== null ? endMeta.minute + SLOT_STEP_MIN : null,
      unitCount: keys.length,
      freeCount: m.freeCount,
      respondedCount: m.respondedCount,
      busyIds: m.busyIds,
      busyNames: m.busyNames,
      title,
      subLabel,
    };
  });

  matches.sort((a, b) => {
    if (b.freeCount !== a.freeCount) return b.freeCount - a.freeCount;
    if (b.unitCount !== a.unitCount) return b.unitCount - a.unitCount;
    if (a.dateStart !== b.dateStart) return a.dateStart.localeCompare(b.dateStart);
    return (a.startMin || 0) - (b.startMin || 0);
  });

  return {
    matches: matches.slice(0, 5),
    respondedCount: responded.length,
    pendingCount: pending.length,
    requiredCount: requiredIds.size,
  };
}

export type EventValidationCode =
  | 'INVALID_DATE_RANGE'
  | 'DATE_SPAN_TOO_LONG'
  | 'INVALID_DEADLINE'
  | 'INVALID_DAILY_WINDOW'
  | 'DURATION_EXCEEDS_RANGE'
  | 'SLOT_DURATION_EXCEEDS_RANGE';

export interface EventValidationResult {
  ok: boolean;
  code?: EventValidationCode;
  maxDays?: number;
}

export function validateEventDatesAndDuration(input: {
  mode: EventMode;
  searchStart: string;
  searchEnd: string;
  dayStartMin: number;
  dayEndMin: number;
  durationMode: DurationMode;
  durationValue: number;
  deadline: string | null;
}): EventValidationResult {
  if (!input.searchStart || !input.searchEnd || input.searchEnd < input.searchStart) {
    return { ok: false, code: 'INVALID_DATE_RANGE' };
  }

  const totalDays = diffDays(input.searchStart, input.searchEnd) + 1;
  if (input.mode === 'dateOnly' && totalDays > 60) {
    return { ok: false, code: 'DATE_SPAN_TOO_LONG', maxDays: 60 };
  }
  if (input.mode === 'timeSlot' && totalDays > 14) {
    return { ok: false, code: 'DATE_SPAN_TOO_LONG', maxDays: 14 };
  }

  if (input.deadline && input.deadline.trim()) {
    const deadlineDate = input.deadline.trim().slice(0, 10);
    if (deadlineDate > input.searchStart) {
      return { ok: false, code: 'INVALID_DEADLINE' };
    }
  }

  if (input.mode === 'dateOnly') {
    if (input.durationMode === 'fixed' && (input.durationValue < 1 || input.durationValue > totalDays)) {
      return { ok: false, code: 'DURATION_EXCEEDS_RANGE', maxDays: totalDays };
    }
  } else {
    if (input.dayStartMin < 0 || input.dayEndMin > 1440 || input.dayEndMin <= input.dayStartMin) {
      return { ok: false, code: 'INVALID_DAILY_WINDOW' };
    }
    const maxHalfHours = Math.floor((input.dayEndMin - input.dayStartMin) / 30);
    if (input.durationMode === 'fixed' && (input.durationValue < 1 || input.durationValue > maxHalfHours)) {
      return { ok: false, code: 'SLOT_DURATION_EXCEEDS_RANGE' };
    }
  }

  return { ok: true, maxDays: totalDays };
}
