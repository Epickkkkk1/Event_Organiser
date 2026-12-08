import { nanoid } from 'nanoid';
import { getParticipantCellInfo, validateEventDatesAndDuration } from '../consensus';
import { PRESET_COLORS } from '../colors';
import { parseCellKey } from '../dates';
import type {
  ConfirmedWindow,
  DurationMode,
  EventDTO,
  EventMode,
  EventResponseDTO,
  ParticipantDTO,
  ParticipantStatus,
  RecurringRule,
  ViewMode,
} from '../types';
import {
  generateToken,
  parseTokenHashes,
  sha256,
  verifyHostToken,
  verifyParticipantToken,
} from './auth';
import type { EventRepository, EventRow, ParticipantRow, RuleRow } from './repoTypes';
import { getSupabaseRepo } from './supabaseRepo';

export class ServiceError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function getRepo(): Promise<EventRepository> {
  if (isSupabaseConfigured()) {
    return getSupabaseRepo();
  }
  const { getSqliteRepo } = await import('./sqliteRepo');
  return getSqliteRepo();
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function createEvent(input: {
  title: string;
  hostName: string;
  hostColor?: string;
  mode: EventMode;
  searchStart: string;
  searchEnd: string;
  dayStartMin?: number;
  dayEndMin?: number;
  durationMode: DurationMode;
  durationValue: number;
  location?: string;
  description?: string;
  deadline?: string | null;
}): Promise<{ eventId: string; hostToken: string; participantId: string; participantToken: string }> {
  const title = (input.title || '').trim().slice(0, 120);
  const hostName = (input.hostName || '').trim().slice(0, 40);
  if (!title || !hostName) {
    throw new ServiceError(400, 'MISSING_FIELDS', 'Title and host name are required');
  }

  const mode: EventMode = input.mode === 'dateOnly' ? 'dateOnly' : 'timeSlot';
  const dayStartMin = mode === 'timeSlot' ? Number(input.dayStartMin ?? 540) : 540;
  const dayEndMin = mode === 'timeSlot' ? Number(input.dayEndMin ?? 1320) : 1320;
  const durationMode: DurationMode = input.durationMode === 'flexible' ? 'flexible' : 'fixed';
  const durationValue = Math.max(1, Number(input.durationValue) || 1);
  const deadline = input.deadline && input.deadline.trim() ? input.deadline.trim() : null;

  const validation = validateEventDatesAndDuration({
    mode,
    searchStart: input.searchStart,
    searchEnd: input.searchEnd,
    dayStartMin,
    dayEndMin,
    durationMode,
    durationValue,
    deadline,
  });

  if (!validation.ok) {
    throw new ServiceError(400, validation.code || 'VALIDATION_ERROR');
  }

  const repo = await getRepo();
  const now = Date.now();
  const eventId = nanoid(10);
  const hostParticipantId = nanoid(10);
  const hostToken = generateToken();
  const participantToken = generateToken();
  const hostColor = (input.hostColor || '').trim() || PRESET_COLORS[0];

  const eventRow: EventRow = {
    id: eventId,
    host_token_hash: sha256(hostToken),
    host_participant_id: hostParticipantId,
    host_user_id: null,
    discord_guild_id: null,
    discord_guild_name: null,
    restrict_to_guild: 0,
    title,
    mode,
    status: 'polling',
    search_start: input.searchStart,
    search_end: input.searchEnd,
    day_start_min: dayStartMin,
    day_end_min: dayEndMin,
    duration_mode: durationMode,
    duration_value: durationValue,
    location: (input.location || '').trim().slice(0, 120),
    description: (input.description || '').trim().slice(0, 500),
    deadline,
    view_mode_override: null,
    confirmed_json: null,
    created_at: now,
    updated_at: now,
  };

  const hostParticipantRow: ParticipantRow = {
    id: hostParticipantId,
    event_id: eventId,
    name: hostName,
    color: hostColor,
    status: 'pending',
    required_by_host: 1,
    pin_hash: null,
    edit_tokens_json: JSON.stringify([sha256(participantToken)]),
    manual_busy_json: '[]',
    discord_user_id: null,
    avatar_url: null,
    created_at: now,
  };

  await repo.insertEventAndHost(eventRow, hostParticipantRow);

  return { eventId, hostToken, participantId: hostParticipantId, participantToken };
}

export async function getSanitizedEvent(
  eventId: string,
  tokens: { hostToken?: string | null; participantToken?: string | null } = {}
): Promise<EventResponseDTO | null> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) return null;

  const participantRows = await repo.getParticipantsByEventId(eventId);

  const isHostViewer = verifyHostToken(rawEvent.host_token_hash, tokens.hostToken);
  let viewerParticipantId: string | null = null;
  for (const p of participantRows) {
    if (verifyParticipantToken(p.edit_tokens_json, tokens.participantToken)) {
      viewerParticipantId = p.id;
      break;
    }
  }
  if (!viewerParticipantId && isHostViewer) {
    viewerParticipantId = rawEvent.host_participant_id;
  }

  const participantIds = participantRows.map((p) => p.id);
  const rulesByParticipant = new Map<string, RuleRow[]>();
  const ruleRows = await repo.getRulesByParticipantIds(participantIds);
  for (const r of ruleRows) {
    if (!rulesByParticipant.has(r.participant_id)) {
      rulesByParticipant.set(r.participant_id, []);
    }
    rulesByParticipant.get(r.participant_id)!.push(r);
  }

  const hostParticipant = participantRows.find((p) => p.id === rawEvent.host_participant_id);
  const confirmed = safeParseJson<ConfirmedWindow | null>(rawEvent.confirmed_json, null);

  const event: EventDTO = {
    id: rawEvent.id,
    hostParticipantId: rawEvent.host_participant_id,
    hostName: hostParticipant ? hostParticipant.name : 'Host',
    hostUserId: rawEvent.host_user_id ?? null,
    discordGuildId: rawEvent.discord_guild_id ?? null,
    discordGuildName: rawEvent.discord_guild_name ?? null,
    restrictToGuild: rawEvent.restrict_to_guild === 1,
    title: rawEvent.title,
    mode: rawEvent.mode,
    status: rawEvent.status,
    searchStart: rawEvent.search_start,
    searchEnd: rawEvent.search_end,
    dayStartMin: rawEvent.day_start_min,
    dayEndMin: rawEvent.day_end_min,
    durationMode: rawEvent.duration_mode,
    durationValue: rawEvent.duration_value,
    location: rawEvent.location,
    description: rawEvent.description,
    deadline: rawEvent.deadline,
    viewModeOverride: rawEvent.view_mode_override,
    confirmed,
    createdAt: rawEvent.created_at,
    updatedAt: rawEvent.updated_at,
  };

  const participants: ParticipantDTO[] = participantRows.map((p) => {
    const isOwner = viewerParticipantId !== null && p.id === viewerParticipantId;
    const rawRules = rulesByParticipant.get(p.id) || [];

    const recurringRules: RecurringRule[] = rawRules
      .filter((r) => isOwner || r.enabled === 1)
      .map((r) => ({
        id: r.id,
        label: isOwner || r.is_public_label === 1 ? r.label : '',
        days: safeParseJson<number[]>(r.days_json, []),
        startMin: r.start_min,
        endMin: r.end_min,
        isPublicLabel: r.is_public_label === 1,
        enabled: r.enabled === 1,
        exceptions: safeParseJson<string[]>(r.exceptions_json, []),
      }));

    return {
      id: p.id,
      eventId: p.event_id,
      name: p.name,
      color: p.color,
      status: p.status,
      requiredByHost: p.required_by_host === 1,
      hasPin: !!p.pin_hash,
      manualBusy: safeParseJson<string[]>(p.manual_busy_json, []),
      recurringRules,
      discordUserId: p.discord_user_id ?? null,
      avatarUrl: p.avatar_url ?? null,
      createdAt: p.created_at,
    };
  });

  return {
    event,
    participants,
    viewer: {
      isHost: isHostViewer,
      participantId: viewerParticipantId,
    },
  };
}

export async function updateEvent(
  eventId: string,
  hostToken: string | null | undefined,
  patch: {
    title?: string;
    location?: string;
    description?: string;
    searchStart?: string;
    searchEnd?: string;
    dayStartMin?: number;
    dayEndMin?: number;
    durationMode?: DurationMode;
    durationValue?: number;
    deadline?: string | null;
    viewModeOverride?: ViewMode | null;
  }
): Promise<EventResponseDTO> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!verifyHostToken(rawEvent.host_token_hash, hostToken)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }

  const nextTitle = patch.title !== undefined ? patch.title.trim().slice(0, 120) : rawEvent.title;
  if (!nextTitle) throw new ServiceError(400, 'MISSING_TITLE');

  const nextSearchStart = patch.searchStart ?? rawEvent.search_start;
  const nextSearchEnd = patch.searchEnd ?? rawEvent.search_end;
  const nextDayStartMin =
    rawEvent.mode === 'timeSlot' && patch.dayStartMin !== undefined ? Number(patch.dayStartMin) : rawEvent.day_start_min;
  const nextDayEndMin =
    rawEvent.mode === 'timeSlot' && patch.dayEndMin !== undefined ? Number(patch.dayEndMin) : rawEvent.day_end_min;
  const nextDurationMode: DurationMode =
    patch.durationMode !== undefined ? (patch.durationMode === 'flexible' ? 'flexible' : 'fixed') : rawEvent.duration_mode;
  const nextDurationValue =
    patch.durationValue !== undefined ? Math.max(1, Number(patch.durationValue) || 1) : rawEvent.duration_value;
  const nextDeadline =
    patch.deadline !== undefined ? (patch.deadline && patch.deadline.trim() ? patch.deadline.trim() : null) : rawEvent.deadline;

  const validation = validateEventDatesAndDuration({
    mode: rawEvent.mode,
    searchStart: nextSearchStart,
    searchEnd: nextSearchEnd,
    dayStartMin: nextDayStartMin,
    dayEndMin: nextDayEndMin,
    durationMode: nextDurationMode,
    durationValue: nextDurationValue,
    deadline: nextDeadline,
  });

  if (!validation.ok) {
    throw new ServiceError(400, validation.code || 'VALIDATION_ERROR');
  }

  const nextLocation = patch.location !== undefined ? patch.location.trim().slice(0, 120) : rawEvent.location;
  const nextDescription = patch.description !== undefined ? patch.description.trim().slice(0, 500) : rawEvent.description;
  const nextViewOverride =
    patch.viewModeOverride !== undefined ? patch.viewModeOverride : rawEvent.view_mode_override;

  await repo.updateEventRow(eventId, {
    title: nextTitle,
    location: nextLocation,
    description: nextDescription,
    search_start: nextSearchStart,
    search_end: nextSearchEnd,
    day_start_min: nextDayStartMin,
    day_end_min: nextDayEndMin,
    duration_mode: nextDurationMode,
    duration_value: nextDurationValue,
    deadline: nextDeadline,
    view_mode_override: nextViewOverride,
    updated_at: Date.now(),
  });

  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, { hostToken }))!;
}

export async function confirmEvent(
  eventId: string,
  hostToken: string | null | undefined,
  keys: string[]
): Promise<EventResponseDTO> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!verifyHostToken(rawEvent.host_token_hash, hostToken)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new ServiceError(400, 'INVALID_KEYS');
  }

  const fullState = (await getSanitizedEvent(eventId, { hostToken }))!;
  const sortedKeys = [...keys];
  const firstMeta = parseCellKey(rawEvent.mode, sortedKeys[0]);
  const lastMeta = parseCellKey(rawEvent.mode, sortedKeys[sortedKeys.length - 1]);
  const responded = fullState.participants.filter((p) => p.status === 'responded');
  const busyNames: string[] = [];

  for (const p of responded) {
    const busyHere = sortedKeys.some((k) => getParticipantCellInfo(rawEvent.mode, p, k, p.id, 'Busy', 'Recurring').isBusy);
    if (busyHere) busyNames.push(p.name);
  }

  const confirmed: ConfirmedWindow = {
    dateStart: firstMeta.dateStr,
    dateEnd: lastMeta.dateStr,
    startMin: firstMeta.minute,
    endMin: lastMeta.minute !== null ? lastMeta.minute + 30 : null,
    keys: sortedKeys,
    freeCount: responded.length - busyNames.length,
    respondedCount: responded.length,
    busyNames,
  };

  await repo.updateEventConfirmed(eventId, 'confirmed', JSON.stringify(confirmed), Date.now());
  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, { hostToken }))!;
}

export async function unlockEvent(eventId: string, hostToken: string | null | undefined): Promise<EventResponseDTO> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!verifyHostToken(rawEvent.host_token_hash, hostToken)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }

  await repo.updateEventConfirmed(eventId, 'polling', null, Date.now());
  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, { hostToken }))!;
}

export async function addParticipant(
  eventId: string,
  input: { name: string; color?: string; pin?: string | null }
): Promise<{ participantId: string; participantToken: string; state: EventResponseDTO }> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');

  const name = (input.name || '').trim().slice(0, 40);
  if (!name) throw new ServiceError(400, 'MISSING_NAME');

  const existingCount = await repo.countParticipants(eventId);
  const color = (input.color || '').trim() || PRESET_COLORS[existingCount % PRESET_COLORS.length];
  const pinTrimmed = input.pin ? input.pin.trim() : '';
  if (pinTrimmed && !/^\d{4}$/.test(pinTrimmed)) {
    throw new ServiceError(400, 'INVALID_PIN_FORMAT');
  }

  const participantId = nanoid(10);
  const participantToken = generateToken();
  const now = Date.now();

  await repo.insertParticipant({
    id: participantId,
    event_id: eventId,
    name,
    color,
    status: 'pending',
    required_by_host: 0,
    pin_hash: pinTrimmed ? sha256(pinTrimmed) : null,
    edit_tokens_json: JSON.stringify([sha256(participantToken)]),
    manual_busy_json: '[]',
    discord_user_id: null,
    avatar_url: null,
    created_at: now,
  });

  await repo.notifyEventUpdated(eventId);
  return {
    participantId,
    participantToken,
    state: (await getSanitizedEvent(eventId, { participantToken }))!,
  };
}

export async function rejoinParticipant(
  eventId: string,
  input: { participantId: string; pin?: string | null }
): Promise<{ participantId: string; participantToken: string; state: EventResponseDTO }> {
  const repo = await getRepo();
  const pRow = await repo.getParticipantById(eventId, input.participantId);
  if (!pRow) throw new ServiceError(404, 'PARTICIPANT_NOT_FOUND');

  if (pRow.pin_hash) {
    const provided = (input.pin || '').trim();
    if (!provided || sha256(provided) !== pRow.pin_hash) {
      throw new ServiceError(401, 'WRONG_PIN');
    }
  }

  const participantToken = generateToken();
  const hashes = parseTokenHashes(pRow.edit_tokens_json);
  hashes.push(sha256(participantToken));
  const capped = hashes.slice(-10);

  await repo.updateParticipantTokens(pRow.id, JSON.stringify(capped));

  return {
    participantId: pRow.id,
    participantToken,
    state: (await getSanitizedEvent(eventId, { participantToken }))!,
  };
}

export async function updateParticipant(
  eventId: string,
  participantId: string,
  tokens: { hostToken?: string | null; participantToken?: string | null },
  patch: {
    name?: string;
    color?: string;
    status?: ParticipantStatus;
    requiredByHost?: boolean;
    manualBusy?: string[];
    recurringRules?: RecurringRule[];
  }
): Promise<EventResponseDTO> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');

  const pRow = await repo.getParticipantById(eventId, participantId);
  if (!pRow) throw new ServiceError(404, 'PARTICIPANT_NOT_FOUND');

  const isHostViewer = verifyHostToken(rawEvent.host_token_hash, tokens.hostToken);
  const isSelf =
    verifyParticipantToken(pRow.edit_tokens_json, tokens.participantToken) ||
    (isHostViewer && participantId === rawEvent.host_participant_id);

  if (patch.requiredByHost !== undefined && !isHostViewer) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }

  const isSelfMutation =
    patch.name !== undefined ||
    patch.color !== undefined ||
    patch.status !== undefined ||
    patch.manualBusy !== undefined ||
    patch.recurringRules !== undefined;

  if (isSelfMutation && !isSelf) {
    throw new ServiceError(403, 'FORBIDDEN_PARTICIPANT');
  }

  const nextName = patch.name !== undefined ? patch.name.trim().slice(0, 40) : pRow.name;
  if (!nextName) throw new ServiceError(400, 'MISSING_NAME');
  const nextColor = patch.color !== undefined ? patch.color.trim() : pRow.color;
  const nextStatus: ParticipantStatus =
    patch.status !== undefined ? (patch.status === 'responded' ? 'responded' : 'pending') : pRow.status;
  const nextRequired =
    patch.requiredByHost !== undefined ? (patch.requiredByHost ? 1 : 0) : pRow.required_by_host;
  const nextManualBusy =
    patch.manualBusy !== undefined
      ? JSON.stringify([...new Set(patch.manualBusy.filter((k) => typeof k === 'string'))])
      : pRow.manual_busy_json;

  let newRuleRows: RuleRow[] | undefined = undefined;
  if (patch.recurringRules !== undefined) {
    const baseNow = Date.now();
    newRuleRows = patch.recurringRules.map((rule, idx) => {
      const ruleId = rule.id && rule.id.trim() ? rule.id.trim() : nanoid(10);
      const days = Array.isArray(rule.days)
        ? [...new Set(rule.days.map(Number).filter((d) => d >= 0 && d <= 6))].sort()
        : [];
      const exceptions = Array.isArray(rule.exceptions)
        ? [...new Set(rule.exceptions.filter((x) => typeof x === 'string'))]
        : [];
      return {
        id: ruleId,
        participant_id: participantId,
        label: (rule.label || '').trim().slice(0, 60),
        days_json: JSON.stringify(days),
        start_min: Number(rule.startMin ?? 540),
        end_min: Number(rule.endMin ?? 1080),
        is_public_label: rule.isPublicLabel ? 1 : 0,
        enabled: rule.enabled !== false ? 1 : 0,
        exceptions_json: JSON.stringify(exceptions),
        created_at: baseNow + idx,
      };
    });
  }

  await repo.updateParticipantAndRules(
    eventId,
    participantId,
    {
      name: nextName,
      color: nextColor,
      status: nextStatus,
      required_by_host: nextRequired,
      manual_busy_json: nextManualBusy,
    },
    newRuleRows,
    Date.now()
  );

  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, tokens))!;
}

export async function removeParticipant(
  eventId: string,
  hostToken: string | null | undefined,
  participantId: string
): Promise<EventResponseDTO> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!verifyHostToken(rawEvent.host_token_hash, hostToken)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }
  if (participantId === rawEvent.host_participant_id) {
    throw new ServiceError(400, 'CANNOT_REMOVE_HOST');
  }

  await repo.deleteParticipant(eventId, participantId, Date.now());
  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, { hostToken }))!;
}
