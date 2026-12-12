import { nanoid } from 'nanoid';
import { busyBlockCoversCell, getParticipantCellInfo, validateEventDatesAndDuration } from '../consensus';
import {
  assignInitialAccountColor,
  isValidHexColor,
  normalizeHexColor,
  pickUniqueAccountColor,
  PRESET_COLORS,
} from '../colors';
import { addDays, diffDays, getWeekdayMon0, parseCellKey, SLOT_STEP_MIN } from '../dates';
import type {
  ConfirmedWindow,
  DiscordGuildSummary,
  DurationMode,
  EventDTO,
  EventMode,
  EventResponseDTO,
  ParticipantDTO,
  ParticipantStatus,
  RecurringRule,
  UserBusyBlockDTO,
  UserDTO,
  UserRoutineDTO,
  ViewMode,
} from '../types';
import {
  filterAllowedGuilds,
  generateToken,
  parseTokenHashes,
  parseUserGuildsJson,
  sha256,
  verifyHostToken,
  verifyParticipantToken,
  type SessionPayload,
} from './auth';
import {
  DiscordApiError,
  deleteScheduledEvent,
  isDiscordBotConfigured,
  listScheduledEventUsers,
  postOrUpdatePollAnnouncement,
  syncScheduledEventMetadata,
} from './discordApi';
import { ServiceError } from './errors';
import type {
  EventRepository,
  EventRow,
  ParticipantRow,
  PollingParticipantRules,
  RuleRow,
  UserBusyBlockRow,
  UserRoutineRow,
  UserRow,
} from './repoTypes';
import { getSupabaseRepo, getSupabaseSecretKey, getSupabaseServerUrl } from './supabaseRepo';

export { ServiceError } from './errors';

export interface ViewerAuth {
  session?: SessionPayload | null;
  hostToken?: string | null;
  participantToken?: string | null;
}

export type DashboardEventDTO = EventDTO & {
  role: 'host' | 'joined' | 'guild';
  participantCount: number;
  respondedCount: number;
};

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseServerUrl() && getSupabaseSecretKey());
}

export async function getRepo(): Promise<EventRepository> {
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

export function toUserDTO(row: UserRow): UserDTO {
  return {
    id: row.id,
    username: row.username,
    globalName: row.global_name,
    avatarUrl: row.avatar_url,
    defaultColor: row.default_color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function reconcilePeerAccountColors(
  repo: EventRepository,
  viewerUserId: string,
  guildIds: string[]
): Promise<{ users: UserRow[]; takenByOthers: string[] }> {
  const peers = await repo.listUsersSharingGuilds(viewerUserId, guildIds);
  const sorted = [...peers].sort(
    (a, b) => (a.created_at - b.created_at) || a.id.localeCompare(b.id)
  );

  const used = new Set<string>();
  const reconciledById = new Map<string, UserRow>();

  for (const u of sorted) {
    const valid = isValidHexColor(u.default_color);
    const norm = valid ? normalizeHexColor(u.default_color!) : '';
    if (norm && !used.has(norm)) {
      used.add(norm);
      if (u.default_color !== norm) {
        const now = Date.now();
        await repo.updateUserDefaultColor(u.id, norm, now);
        reconciledById.set(u.id, { ...u, default_color: norm, updated_at: now });
      } else {
        reconciledById.set(u.id, u);
      }
    } else {
      const nextColor = pickUniqueAccountColor(u.id, used);
      used.add(nextColor);
      const now = Date.now();
      await repo.updateUserDefaultColor(u.id, nextColor, now);
      const affected = await repo.updateParticipantColorByDiscordUser(u.id, nextColor, now);
      if (affected.length > 0) {
        await Promise.all(affected.map((eid) => repo.notifyEventUpdated(eid)));
      }
      reconciledById.set(u.id, { ...u, default_color: nextColor, updated_at: now });
    }
  }

  const reconciledUsers = peers.map((p) => reconciledById.get(p.id) ?? p);
  const takenSet = new Set<string>();
  for (const u of reconciledUsers) {
    if (u.id !== viewerUserId && isValidHexColor(u.default_color)) {
      takenSet.add(normalizeHexColor(u.default_color!));
    }
  }

  return {
    users: reconciledUsers,
    takenByOthers: [...takenSet].sort(),
  };
}

export async function ensureUserAccountColor(
  repo: EventRepository,
  user: UserRow,
  guildIds?: string[]
): Promise<string> {
  const effectiveGuildIds =
    guildIds ?? parseUserGuildsJson(user.guilds_json).map((g) => g.id);
  const { users, takenByOthers } = await reconcilePeerAccountColors(
    repo,
    user.id,
    effectiveGuildIds
  );
  const self = users.find((u) => u.id === user.id);
  if (self && isValidHexColor(self.default_color)) {
    return normalizeHexColor(self.default_color!);
  }
  const takenSet = new Set(takenByOthers);
  if (isValidHexColor(user.default_color)) {
    const norm = normalizeHexColor(user.default_color!);
    if (!takenSet.has(norm)) {
      return norm;
    }
  }
  const assigned = pickUniqueAccountColor(user.id, takenSet);
  await repo.updateUserDefaultColor(user.id, assigned, Date.now());
  return assigned;
}

export function toUserRoutineDTO(row: UserRoutineRow): UserRoutineDTO {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    days: safeParseJson<number[]>(row.days_json, []),
    startMin: row.start_min,
    endMin: row.end_min,
    isPublicLabel: row.is_public_label === 1,
    enabled: row.enabled === 1,
    exceptions: safeParseJson<string[]>(row.exceptions_json, []),
    startDate: row.start_date ?? null,
    endDate: row.end_date ?? null,
    createdAt: row.created_at,
  };
}

export function toUserBusyBlockDTO(row: UserBusyBlockRow): UserBusyBlockDTO {
  return {
    id: row.id,
    userId: row.user_id,
    dateStart: row.date_start,
    dateEnd: row.date_end,
    startMin: row.start_min,
    endMin: row.end_min,
    label: row.label,
    isPublicLabel: row.is_public_label === 1,
    createdAt: row.created_at,
  };
}

export function toEventDTO(rawEvent: EventRow, hostName: string): EventDTO {
  return {
    id: rawEvent.id,
    hostParticipantId: rawEvent.host_participant_id,
    hostName,
    hostUserId: rawEvent.host_user_id ?? null,
    discordGuildId: rawEvent.discord_guild_id ?? null,
    discordGuildName: rawEvent.discord_guild_name ?? null,
    restrictToGuild: rawEvent.restrict_to_guild === 1,
    discordChannelId: rawEvent.discord_channel_id ?? null,
    discordAnnouncementMessageId: rawEvent.discord_announcement_message_id ?? null,
    discordScheduledEventId: rawEvent.discord_scheduled_event_id ?? null,
    discordEventUrl: rawEvent.discord_event_url ?? null,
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
    confirmed: safeParseJson<ConfirmedWindow | null>(rawEvent.confirmed_json, null),
    createdAt: rawEvent.created_at,
    updatedAt: rawEvent.updated_at,
  };
}

function normalizeViewerAuth(auth: string | null | undefined | ViewerAuth): ViewerAuth {
  if (typeof auth === 'string' || auth === null || auth === undefined) {
    return { hostToken: auth ?? null };
  }
  return auth;
}

function isAuthorizedHost(rawEvent: EventRow, auth: ViewerAuth): boolean {
  if (rawEvent.host_user_id) {
    return Boolean(auth.session && rawEvent.host_user_id === auth.session.userId);
  }
  return verifyHostToken(rawEvent.host_token_hash, auth.hostToken);
}

export async function getAuthorizedHostEvent(
  eventId: string,
  auth: ViewerAuth
): Promise<EventResponseDTO> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) {
    throw new ServiceError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }
  if (!isAuthorizedHost(rawEvent, auth)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST', 'Only the event host can perform this action');
  }
  return buildSanitizedEvent(repo, rawEvent, auth);
}

export async function updateEventDiscordMetadata(
  eventId: string,
  auth: ViewerAuth,
  patch: {
    discordGuildId?: string | null;
    discordGuildName?: string | null;
    discordChannelId?: string | null;
    discordAnnouncementMessageId?: string | null;
    discordScheduledEventId?: string | null;
    discordEventUrl?: string | null;
  }
): Promise<EventResponseDTO> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) {
    throw new ServiceError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }
  if (!isAuthorizedHost(rawEvent, auth)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST', 'Only the event host can perform this action');
  }

  await repo.updateEventDiscordMeta(
    eventId,
    {
      discord_guild_id: patch.discordGuildId,
      discord_guild_name: patch.discordGuildName,
      discord_channel_id: patch.discordChannelId,
      discord_announcement_message_id: patch.discordAnnouncementMessageId,
      discord_scheduled_event_id: patch.discordScheduledEventId,
      discord_event_url: patch.discordEventUrl,
    },
    Date.now()
  );
  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, auth))!;
}

export async function resolveSessionGuilds(
  session: SessionPayload | null | undefined
): Promise<DiscordGuildSummary[]> {
  if (!session) return [];
  const repo = await getRepo();
  const user = await repo.getUserById(session.userId);
  const dbGuilds = parseUserGuildsJson(user?.guilds_json);
  if (dbGuilds.length > 0) {
    return filterAllowedGuilds(dbGuilds);
  }
  return filterAllowedGuilds(session.guilds);
}

export function assertGuildAccess(
  rawEvent: EventRow,
  session: SessionPayload,
  resolvedGuilds?: DiscordGuildSummary[]
): void {
  if (rawEvent.restrict_to_guild === 1 && rawEvent.discord_guild_id) {
    const guilds = resolvedGuilds ?? session.guilds;
    const inGuild = guilds.some((g) => g.id === rawEvent.discord_guild_id);
    if (!inGuild) {
      throw new ServiceError(
        403,
        'GUILD_RESTRICTED',
        'This event is restricted to members of a Discord server you are not in'
      );
    }
  }
}

export async function listEventsForSession(session: SessionPayload): Promise<DashboardEventDTO[]> {
  const repo = await getRepo();
  const resolvedGuilds = await resolveSessionGuilds(session);
  const guildIds = resolvedGuilds.map((g) => g.id);
  const rows = await repo.listEventsForUser(session.userId, guildIds);

  const items = await Promise.all(
    rows.map(async (row) => {
      const participants = await repo.getParticipantsByEventId(row.id);
      const hostParticipant = participants.find((p) => p.id === row.host_participant_id);
      const participantCount = participants.length;
      const respondedCount = participants.filter((p) => p.status === 'responded').length;

      let role: 'host' | 'joined' | 'guild' = 'guild';
      if (row.host_user_id === session.userId) {
        role = 'host';
      } else if (participants.some((p) => p.discord_user_id === session.userId)) {
        role = 'joined';
      }

      return {
        ...toEventDTO(row, hostParticipant ? hostParticipant.name : 'Host'),
        role,
        participantCount,
        respondedCount,
      };
    })
  );

  return items;
}

export const EVSYNC_PREFIX = 'evsync:';

function copyUserRoutinesToRuleRows(
  participantId: string,
  savedRoutines: UserRoutineRow[],
  baseNow: number
): RuleRow[] {
  return savedRoutines.map((r, idx) => ({
    id: nanoid(10),
    participant_id: participantId,
    label: r.label,
    days_json: r.days_json,
    start_min: r.start_min,
    end_min: r.end_min,
    is_public_label: r.is_public_label,
    enabled: r.enabled,
    exceptions_json: r.exceptions_json ?? '[]',
    start_date: r.start_date ?? null,
    end_date: r.end_date ?? null,
    created_at: baseNow + idx,
  }));
}

export function manualBusyToBusyBlocks(
  mode: EventMode,
  manualBusy: string[],
  eventId: string,
  userId: string
): UserBusyBlockRow[] {
  const unique = [...new Set(manualBusy.filter((k) => typeof k === 'string' && k.trim().length > 0))];
  if (unique.length === 0) return [];
  const now = Date.now();
  const rows: UserBusyBlockRow[] = [];

  if (mode === 'dateOnly') {
    const sorted = unique.sort();
    let runStart = sorted[0];
    let runEnd = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (diffDays(runEnd, sorted[i]) === 1) {
        runEnd = sorted[i];
      } else {
        rows.push({
          id: `${EVSYNC_PREFIX}${eventId}:${runStart}:${runEnd}`,
          user_id: userId,
          date_start: runStart,
          date_end: runEnd,
          start_min: null,
          end_min: null,
          label: '',
          is_public_label: 0,
          created_at: now + rows.length,
        });
        runStart = sorted[i];
        runEnd = sorted[i];
      }
    }
    rows.push({
      id: `${EVSYNC_PREFIX}${eventId}:${runStart}:${runEnd}`,
      user_id: userId,
      date_start: runStart,
      date_end: runEnd,
      start_min: null,
      end_min: null,
      label: '',
      is_public_label: 0,
      created_at: now + rows.length,
    });
    return rows;
  }

  const byDate = new Map<string, number[]>();
  for (const k of unique) {
    const { dateStr, minute } = parseCellKey('timeSlot', k);
    if (!dateStr || minute === null || !Number.isFinite(minute)) continue;
    if (!byDate.has(dateStr)) byDate.set(dateStr, []);
    byDate.get(dateStr)!.push(minute);
  }

  for (const dateStr of [...byDate.keys()].sort()) {
    const mins = [...new Set(byDate.get(dateStr)!)].sort((a, b) => a - b);
    const has15Diff = mins.some((m, idx) => idx > 0 && m - mins[idx - 1] === SLOT_STEP_MIN);
    const has30Diff = mins.some((m, idx) => idx > 0 && m - mins[idx - 1] === 30);
    const step = !has15Diff && has30Diff && mins.every((m) => m % 30 === 0) ? 30 : SLOT_STEP_MIN;

    let rStart = mins[0];
    let rPrev = mins[0];
    for (let i = 1; i < mins.length; i++) {
      if (mins[i] - rPrev === step) {
        rPrev = mins[i];
      } else {
        rows.push({
          id: `${EVSYNC_PREFIX}${eventId}:${dateStr}:${rStart}:${rPrev + step}`,
          user_id: userId,
          date_start: dateStr,
          date_end: dateStr,
          start_min: rStart,
          end_min: rPrev + step,
          label: '',
          is_public_label: 0,
          created_at: now + rows.length,
        });
        rStart = mins[i];
        rPrev = mins[i];
      }
    }
    rows.push({
      id: `${EVSYNC_PREFIX}${eventId}:${dateStr}:${rStart}:${rPrev + step}`,
      user_id: userId,
      date_start: dateStr,
      date_end: dateStr,
      start_min: rStart,
      end_min: rPrev + step,
      label: '',
      is_public_label: 0,
      created_at: now + rows.length,
    });
  }

  return rows;
}

async function syncManualBusyToAccount(
  repo: EventRepository,
  eventId: string,
  mode: EventMode,
  userId: string,
  manualBusy: string[]
): Promise<void> {
  const prefix = `${EVSYNC_PREFIX}${eventId}:`;
  const existing = await repo.getUserBusyBlocks(userId);
  const existingMatching = existing.filter((b) => b.id.startsWith(prefix));
  const nextBlocks = manualBusyToBusyBlocks(mode, manualBusy, eventId, userId);

  const nextById = new Map(nextBlocks.map((b) => [b.id, b]));
  const existingIds = new Set(existingMatching.map((b) => b.id));

  const idsToDelete = existingMatching.filter((b) => !nextById.has(b.id)).map((b) => b.id);
  const rowsToInsert = nextBlocks.filter((b) => !existingIds.has(b.id));

  if (idsToDelete.length === 0 && rowsToInsert.length === 0) return;
  await repo.syncUserBusyBlocksBatch(userId, idsToDelete, rowsToInsert);
}

export async function createEvent(
  input: {
    title: string;
    hostName?: string;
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
    discordGuildId?: string | null;
    discordGuildName?: string | null;
    restrictToGuild?: boolean;
    discordChannelId?: string | null;
  },
  session?: SessionPayload | null
): Promise<{
  eventId: string;
  hostToken: string;
  participantId: string;
  participantToken: string;
  event: EventDTO;
}> {
  const repo = await getRepo();
  let resolvedHostName = (input.hostName || '').trim().slice(0, 40);
  let resolvedHostColor = (input.hostColor || '').trim();
  let hostUserId: string | null = null;
  let avatarUrl: string | null = null;
  let discordGuildId: string | null = null;
  let discordGuildName: string | null = null;
  let restrictToGuild = 0;
  let discordChannelId: string | null = null;

  if (session) {
    const user = await repo.getUserById(session.userId);
    if (!user) {
      throw new ServiceError(401, 'UNAUTHENTICATED', 'User profile not found; please sign in again');
    }
    hostUserId = session.userId;
    avatarUrl = user.avatar_url;
    if (!resolvedHostName) {
      resolvedHostName = (user.global_name || user.username).trim().slice(0, 40);
    }
    const dbGuilds = parseUserGuildsJson(user.guilds_json);
    const userGuilds = filterAllowedGuilds(dbGuilds.length > 0 ? dbGuilds : session.guilds);
    resolvedHostColor = await ensureUserAccountColor(
      repo,
      user,
      userGuilds.map((g) => g.id)
    );

    const rawGuildId = typeof input.discordGuildId === 'string' ? input.discordGuildId.trim() : '';
    if (rawGuildId) {
      const matchedGuild = userGuilds.find((g) => g.id === rawGuildId);
      if (!matchedGuild) {
        throw new ServiceError(403, 'GUILD_RESTRICTED', 'You must be a member of the selected Discord server');
      }
      discordGuildId = matchedGuild.id;
      discordGuildName =
        typeof input.discordGuildName === 'string' && input.discordGuildName.trim()
          ? input.discordGuildName.trim().slice(0, 100)
          : matchedGuild.name;
      restrictToGuild = input.restrictToGuild ? 1 : 0;
      const rawChannelId = typeof input.discordChannelId === 'string' ? input.discordChannelId.trim() : '';
      discordChannelId = rawChannelId || null;
    }
  }

  const title = (input.title || '').trim().slice(0, 120);
  if (!title || !resolvedHostName) {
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

  const now = Date.now();
  const eventId = nanoid(10);
  const hostParticipantId = nanoid(10);
  const hostToken = generateToken();
  const participantToken = generateToken();
  const hostColor = resolvedHostColor || PRESET_COLORS[0];

  const eventRow: EventRow = {
    id: eventId,
    host_token_hash: sha256(hostToken),
    host_participant_id: hostParticipantId,
    host_user_id: hostUserId,
    discord_guild_id: discordGuildId,
    discord_guild_name: discordGuildName,
    restrict_to_guild: restrictToGuild,
    discord_channel_id: discordChannelId,
    discord_announcement_message_id: null,
    discord_scheduled_event_id: null,
    discord_event_url: null,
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
    name: resolvedHostName,
    color: hostColor,
    status: 'pending',
    required_by_host: 1,
    pin_hash: null,
    edit_tokens_json: JSON.stringify([sha256(participantToken)]),
    manual_busy_json: '[]',
    discord_user_id: hostUserId,
    avatar_url: avatarUrl,
    created_at: now,
  };

  await repo.insertEventAndHost(eventRow, hostParticipantRow);

  if (session) {
    const savedRoutines = await repo.getUserRoutines(session.userId);
    if (savedRoutines.length > 0) {
      const ruleRows = copyUserRoutinesToRuleRows(hostParticipantId, savedRoutines, now);
      await repo.updateParticipantAndRules(
        eventId,
        hostParticipantId,
        {
          name: resolvedHostName,
          color: hostColor,
          status: 'pending',
          required_by_host: 1,
          manual_busy_json: '[]',
        },
        ruleRows,
        now
      );
    }
  }

  return {
    eventId,
    hostToken,
    participantId: hostParticipantId,
    participantToken,
    event: toEventDTO(eventRow, resolvedHostName),
  };
}

export async function getConfirmedEventBusyBlocksByUser(params: {
  repo?: EventRepository;
  userIds: string[];
  rangeStart?: string;
  rangeEnd?: string;
  excludeEventId?: string;
  viewerUserId: string | null;
  viewerGuildIds: string[];
  manualBusyBlocksByUser?: Map<string, UserBusyBlockRow[]>;
}): Promise<Map<string, UserBusyBlockDTO[]>> {
  const result = new Map<string, UserBusyBlockDTO[]>();
  const uniqueUserIds = [
    ...new Set(params.userIds.filter((uid): uid is string => typeof uid === 'string' && uid.length > 0)),
  ];
  if (uniqueUserIds.length === 0) return result;

  const repo = params.repo ?? (await getRepo());
  const confirmedEvents = await repo.listConfirmedEventsForUserIds(uniqueUserIds);

  const overlapping: Array<{ ev: EventRow; confirmed: ConfirmedWindow }> = [];
  for (const ev of confirmedEvents) {
    if (params.excludeEventId && ev.id === params.excludeEventId) continue;
    const confirmed = safeParseJson<ConfirmedWindow | null>(ev.confirmed_json, null);
    if (
      !confirmed ||
      !confirmed.dateStart ||
      !confirmed.dateEnd ||
      !Array.isArray(confirmed.keys) ||
      confirmed.keys.length === 0
    ) {
      continue;
    }
    if (params.rangeStart && confirmed.dateEnd < params.rangeStart) {
      continue;
    }
    if (params.rangeEnd && confirmed.dateStart > params.rangeEnd) {
      continue;
    }
    overlapping.push({ ev, confirmed });
  }

  if (overlapping.length === 0) return result;

  let manualBlocksMap = params.manualBusyBlocksByUser;
  if (!manualBlocksMap) {
    manualBlocksMap = new Map<string, UserBusyBlockRow[]>();
    const allManualRows = await repo.getUserBusyBlocksByUserIds(uniqueUserIds);
    for (const row of allManualRows) {
      if (!manualBlocksMap.has(row.user_id)) {
        manualBlocksMap.set(row.user_id, []);
      }
      manualBlocksMap.get(row.user_id)!.push(row);
    }
  }

  const userIdSet = new Set(uniqueUserIds);
  const viewerGuildSet = new Set(params.viewerGuildIds);

  const eventParticipantsAndRules = await Promise.all(
    overlapping.map(async ({ ev, confirmed }) => {
      const pRows = await repo.getParticipantsByEventId(ev.id);
      const rRows = await repo.getRulesByParticipantIds(pRows.map((p) => p.id));
      return { ev, confirmed, pRows, rRows };
    })
  );

  for (const { ev, confirmed, pRows, rRows } of eventParticipantsAndRules) {
    const rulesByParticipant = new Map<string, RuleRow[]>();
    for (const r of rRows) {
      if (!rulesByParticipant.has(r.participant_id)) {
        rulesByParticipant.set(r.participant_id, []);
      }
      rulesByParticipant.get(r.participant_id)!.push(r);
    }

    for (const p of pRows) {
      if (!p.discord_user_id || !userIdSet.has(p.discord_user_id)) continue;
      if (p.status !== 'responded' && p.id !== ev.host_participant_id) continue;

      const recurringRules: RecurringRule[] = (rulesByParticipant.get(p.id) || [])
        .filter((r) => r.enabled === 1)
        .map((r) => ({
          id: r.id,
          label: r.label,
          days: safeParseJson<number[]>(r.days_json, []),
          startMin: r.start_min,
          endMin: r.end_min,
          isPublicLabel: r.is_public_label === 1,
          enabled: true,
          exceptions: safeParseJson<string[]>(r.exceptions_json, []),
          startDate: r.start_date ?? null,
          endDate: r.end_date ?? null,
        }));

      const manualAccountBlocks: UserBusyBlockDTO[] = (manualBlocksMap.get(p.discord_user_id) || []).map((b) => ({
        ...toUserBusyBlockDTO(b),
        source: 'manual' as const,
      }));

      const tempParticipant: ParticipantDTO = {
        id: p.id,
        eventId: p.event_id,
        name: p.name,
        color: p.color,
        status: p.status,
        requiredByHost: p.required_by_host === 1,
        hasPin: !!p.pin_hash,
        manualBusy: safeParseJson<string[]>(p.manual_busy_json, []),
        recurringRules,
        accountBusyBlocks: manualAccountBlocks,
        discordUserId: p.discord_user_id,
        avatarUrl: p.avatar_url,
        createdAt: p.created_at,
      };

      const hasConflict = confirmed.keys.some(
        (k) => getParticipantCellInfo(ev.mode, tempParticipant, k, p.id, 'Busy', 'Recurring').isBusy
      );
      if (hasConflict) continue;

      const canSeeTitle =
        ev.restrict_to_guild !== 1 ||
        !ev.discord_guild_id ||
        p.discord_user_id === params.viewerUserId ||
        viewerGuildSet.has(ev.discord_guild_id);

      const block: UserBusyBlockDTO = {
        id: `event-${ev.id}`,
        userId: p.discord_user_id,
        dateStart: confirmed.dateStart,
        dateEnd: confirmed.dateEnd,
        startMin: confirmed.startMin,
        endMin: confirmed.endMin,
        label: canSeeTitle ? ev.title : '',
        isPublicLabel: canSeeTitle,
        createdAt: ev.updated_at,
        source: 'confirmedEvent',
        eventId: canSeeTitle ? ev.id : undefined,
      };

      if (!result.has(p.discord_user_id)) {
        result.set(p.discord_user_id, []);
      }
      result.get(p.discord_user_id)!.push(block);
    }
  }

  return result;
}

async function buildSanitizedEvent(
  repo: EventRepository,
  rawEvent: EventRow,
  auth: ViewerAuth,
  resolvedGuilds?: DiscordGuildSummary[]
): Promise<EventResponseDTO> {
  const participantRows = await repo.getParticipantsByEventId(rawEvent.id);

  const isHostViewer = isAuthorizedHost(rawEvent, auth);
  let viewerParticipantId: string | null = null;

  if (auth.session) {
    const matchedByDiscord = participantRows.find((p) => p.discord_user_id === auth.session!.userId);
    if (matchedByDiscord) {
      viewerParticipantId = matchedByDiscord.id;
    }
  }

  if (!viewerParticipantId) {
    for (const p of participantRows) {
      if (p.discord_user_id === null && verifyParticipantToken(p.edit_tokens_json, auth.participantToken)) {
        viewerParticipantId = p.id;
        break;
      }
    }
  }

  const hostParticipant = participantRows.find((p) => p.id === rawEvent.host_participant_id);
  if (!viewerParticipantId && isHostViewer) {
    if (!hostParticipant || hostParticipant.discord_user_id === null || hostParticipant.discord_user_id === auth.session?.userId) {
      viewerParticipantId = rawEvent.host_participant_id;
    }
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

  const discordUserIds = [
    ...new Set(participantRows.map((p) => p.discord_user_id).filter((uid): uid is string => Boolean(uid))),
  ];
  const allManualBusyBlocksByUser = new Map<string, UserBusyBlockRow[]>();
  const busyBlocksByUser = new Map<string, UserBusyBlockRow[]>();
  const sameEventPrefix = `${EVSYNC_PREFIX}${rawEvent.id}:`;
  const busyBlockRows = await repo.getUserBusyBlocksByUserIds(discordUserIds);
  for (const b of busyBlockRows) {
    if (!allManualBusyBlocksByUser.has(b.user_id)) {
      allManualBusyBlocksByUser.set(b.user_id, []);
    }
    allManualBusyBlocksByUser.get(b.user_id)!.push(b);

    if (b.id.startsWith(sameEventPrefix)) continue;
    if (b.date_end < rawEvent.search_start || b.date_start > rawEvent.search_end) continue;
    if (!busyBlocksByUser.has(b.user_id)) {
      busyBlocksByUser.set(b.user_id, []);
    }
    busyBlocksByUser.get(b.user_id)!.push(b);
  }

  const viewerGuildIds = auth.session
    ? (resolvedGuilds ?? (await resolveSessionGuilds(auth.session))).map((g) => g.id)
    : [];
  const confirmedBlocksByUser = await getConfirmedEventBusyBlocksByUser({
    repo,
    userIds: discordUserIds,
    rangeStart: rawEvent.search_start,
    rangeEnd: rawEvent.search_end,
    excludeEventId: rawEvent.id,
    viewerUserId: auth.session?.userId ?? null,
    viewerGuildIds,
    manualBusyBlocksByUser: allManualBusyBlocksByUser,
  });

  const event = toEventDTO(rawEvent, hostParticipant ? hostParticipant.name : 'Host');

  const participants: ParticipantDTO[] = participantRows.map((p) => {
    const isOwner = viewerParticipantId !== null && p.id === viewerParticipantId;
    const rawRules = rulesByParticipant.get(p.id) || [];
    const rawBusyBlocks = p.discord_user_id ? busyBlocksByUser.get(p.discord_user_id) || [] : [];
    const confirmedBlocks = p.discord_user_id ? confirmedBlocksByUser.get(p.discord_user_id) || [] : [];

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
        startDate: r.start_date ?? null,
        endDate: r.end_date ?? null,
      }));

    const accountBusyBlocks: UserBusyBlockDTO[] = [
      ...rawBusyBlocks.map((b) => ({
        ...toUserBusyBlockDTO(b),
        label: isOwner || b.is_public_label === 1 ? b.label : '',
        source: 'manual' as const,
      })),
      ...confirmedBlocks,
    ];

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
      accountBusyBlocks,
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

export async function getSanitizedEvent(
  eventId: string,
  auth: ViewerAuth = {}
): Promise<EventResponseDTO | null> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) return null;
  return buildSanitizedEvent(repo, rawEvent, auth);
}

export async function getAuthorizedEvent(eventId: string, auth: ViewerAuth): Promise<EventResponseDTO> {
  const repo = await getRepo();
  let rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) {
    throw new ServiceError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }
  if (!auth.session) {
    throw new ServiceError(401, 'UNAUTHENTICATED', 'Sign in with Discord to view this event');
  }
  const resolvedGuilds = await resolveSessionGuilds(auth.session);
  assertGuildAccess(rawEvent, auth.session, resolvedGuilds);

  if (rawEvent.discord_guild_id && rawEvent.discord_scheduled_event_id && isDiscordBotConfigured()) {
    const syncRes = await syncDiscordInterestedUsers(rawEvent.id, { silent: true });
    if (!syncRes.skipped && (syncRes.added > 0 || syncRes.removed > 0 || syncRes.upgraded > 0)) {
      rawEvent = (await repo.getEventById(eventId)) ?? rawEvent;
    }
  }

  return buildSanitizedEvent(repo, rawEvent, auth, resolvedGuilds);
}

async function bestEffortSyncDiscordOutbound(
  state: EventResponseDTO,
  appBaseUrl: string | undefined,
  opts: { syncScheduledEvent?: boolean; syncAnnouncement?: boolean }
): Promise<void> {
  if (!appBaseUrl || !isDiscordBotConfigured()) return;

  if (
    opts.syncScheduledEvent &&
    state.event.status === 'confirmed' &&
    state.event.confirmed &&
    state.event.discordGuildId &&
    state.event.discordScheduledEventId
  ) {
    try {
      await syncScheduledEventMetadata({
        guildId: state.event.discordGuildId,
        scheduledEventId: state.event.discordScheduledEventId,
        event: state.event,
        confirmed: state.event.confirmed,
        appBaseUrl,
      });
    } catch (err) {
      console.warn('Best-effort Discord scheduled event metadata sync failed:', err);
    }
  }

  if (
    opts.syncAnnouncement &&
    state.event.discordChannelId &&
    state.event.discordAnnouncementMessageId
  ) {
    const respondedCount = state.participants.filter((p) => p.status === 'responded').length;
    try {
      await postOrUpdatePollAnnouncement({
        channelId: state.event.discordChannelId,
        messageId: state.event.discordAnnouncementMessageId,
        event: state.event,
        appBaseUrl,
        respondedCount,
        totalCount: state.participants.length,
      });
    } catch (err) {
      console.warn('Best-effort Discord poll announcement refresh failed:', err);
    }
  }
}

export async function updateEvent(
  eventId: string,
  auth: string | null | undefined | ViewerAuth,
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
    discordGuildId?: string | null;
    discordGuildName?: string | null;
    restrictToGuild?: boolean;
    discordChannelId?: string | null;
  },
  appBaseUrl?: string
): Promise<EventResponseDTO> {
  const viewerAuth = normalizeViewerAuth(auth);
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!isAuthorizedHost(rawEvent, viewerAuth)) {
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

  let nextGuildId = rawEvent.discord_guild_id;
  let nextGuildName = rawEvent.discord_guild_name;
  let nextRestrict = rawEvent.restrict_to_guild;
  let nextChannelId = rawEvent.discord_channel_id;

  if (patch.discordGuildId !== undefined) {
    const trimmedGid = typeof patch.discordGuildId === 'string' ? patch.discordGuildId.trim() : '';
    if (!trimmedGid) {
      nextGuildId = null;
      nextGuildName = null;
      nextRestrict = 0;
      nextChannelId = null;
    } else {
      const resolvedGuilds = viewerAuth.session ? await resolveSessionGuilds(viewerAuth.session) : [];
      const matched = resolvedGuilds.find((g) => g.id === trimmedGid);
      if (viewerAuth.session && !matched) {
        throw new ServiceError(403, 'GUILD_RESTRICTED', 'You must be a member of the selected Discord server');
      }
      if (trimmedGid !== rawEvent.discord_guild_id && patch.discordChannelId === undefined) {
        nextChannelId = null;
      }
      nextGuildId = trimmedGid;
      nextGuildName =
        typeof patch.discordGuildName === 'string' && patch.discordGuildName.trim()
          ? patch.discordGuildName.trim().slice(0, 100)
          : matched?.name ?? rawEvent.discord_guild_name;
      nextRestrict = patch.restrictToGuild !== undefined ? (patch.restrictToGuild ? 1 : 0) : rawEvent.restrict_to_guild;
    }
  } else if (patch.restrictToGuild !== undefined) {
    nextRestrict = nextGuildId && patch.restrictToGuild ? 1 : 0;
  }

  if (patch.discordChannelId !== undefined) {
    if (!nextGuildId) {
      nextChannelId = null;
    } else {
      const trimmedCid = typeof patch.discordChannelId === 'string' ? patch.discordChannelId.trim() : '';
      nextChannelId = trimmedCid || null;
    }
  }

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
    discord_guild_id: nextGuildId,
    discord_guild_name: nextGuildName,
    restrict_to_guild: nextRestrict,
    discord_channel_id: nextChannelId,
    updated_at: Date.now(),
  });

  await repo.notifyEventUpdated(eventId);
  const fresh = (await getSanitizedEvent(eventId, viewerAuth))!;
  await bestEffortSyncDiscordOutbound(fresh, appBaseUrl, {
    syncScheduledEvent: true,
    syncAnnouncement: true,
  });
  return fresh;
}

export async function confirmEvent(
  eventId: string,
  auth: string | null | undefined | ViewerAuth,
  keys: string[],
  appBaseUrl?: string
): Promise<EventResponseDTO> {
  const viewerAuth = normalizeViewerAuth(auth);
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!isAuthorizedHost(rawEvent, viewerAuth)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new ServiceError(400, 'INVALID_KEYS');
  }

  const fullState = (await getSanitizedEvent(eventId, viewerAuth))!;
  const sortedKeys = [...keys].sort((a, b) => {
    const pa = parseCellKey(rawEvent.mode, a);
    const pb = parseCellKey(rawEvent.mode, b);
    if (pa.dateStr !== pb.dateStr) return pa.dateStr.localeCompare(pb.dateStr);
    return (pa.minute ?? 0) - (pb.minute ?? 0);
  });
  const firstMeta = parseCellKey(rawEvent.mode, sortedKeys[0]);
  const lastMeta = parseCellKey(rawEvent.mode, sortedKeys[sortedKeys.length - 1]);
  const responded = fullState.participants.filter((p) => p.status === 'responded');
  const busyNames: string[] = [];

  for (const p of responded) {
    const busyHere = sortedKeys.some((k) => getParticipantCellInfo(rawEvent.mode, p, k, p.id, 'Busy', 'Recurring').isBusy);
    if (busyHere) busyNames.push(p.name);
  }

  let endMin: number | null = null;
  if (lastMeta.minute !== null) {
    let step = SLOT_STEP_MIN;
    const sameDateMins = sortedKeys
      .map((k) => parseCellKey(rawEvent.mode, k))
      .filter((m) => m.dateStr === lastMeta.dateStr && m.minute !== null)
      .map((m) => m.minute as number)
      .sort((a, b) => a - b);
    if (sameDateMins.length >= 2) {
      const has15 = sameDateMins.some((m, idx) => idx > 0 && m - sameDateMins[idx - 1] === SLOT_STEP_MIN);
      const has30 = sameDateMins.some((m, idx) => idx > 0 && m - sameDateMins[idx - 1] === 30);
      if (!has15 && has30 && sameDateMins.every((m) => m % 30 === 0)) {
        step = 30;
      }
    }
    endMin = lastMeta.minute + step;
  }

  const confirmed: ConfirmedWindow = {
    dateStart: firstMeta.dateStr,
    dateEnd: lastMeta.dateStr,
    startMin: firstMeta.minute,
    endMin,
    keys: sortedKeys,
    freeCount: responded.length - busyNames.length,
    respondedCount: responded.length,
    busyNames,
  };

  await repo.updateEventConfirmed(eventId, 'confirmed', JSON.stringify(confirmed), Date.now());
  await repo.notifyEventUpdated(eventId);
  const fresh = (await getSanitizedEvent(eventId, viewerAuth))!;
  await bestEffortSyncDiscordOutbound(fresh, appBaseUrl, {
    syncAnnouncement: true,
  });
  return fresh;
}

export async function unlockEvent(
  eventId: string,
  auth: string | null | undefined | ViewerAuth,
  appBaseUrl?: string
): Promise<EventResponseDTO> {
  const viewerAuth = normalizeViewerAuth(auth);
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!isAuthorizedHost(rawEvent, viewerAuth)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }

  const now = Date.now();
  await repo.updateEventConfirmed(eventId, 'polling', null, now);

  if (rawEvent.discord_guild_id && rawEvent.discord_scheduled_event_id && isDiscordBotConfigured()) {
    try {
      await deleteScheduledEvent(rawEvent.discord_guild_id, rawEvent.discord_scheduled_event_id);
    } catch (err) {
      console.warn('Best-effort Discord scheduled event deletion on unlock failed:', err);
    }
    await repo.updateEventDiscordMeta(
      eventId,
      {
        discord_scheduled_event_id: null,
        discord_event_url: null,
      },
      now
    );
  }

  await repo.notifyEventUpdated(eventId);
  const fresh = (await getSanitizedEvent(eventId, viewerAuth))!;
  await bestEffortSyncDiscordOutbound(fresh, appBaseUrl, {
    syncAnnouncement: true,
  });
  return fresh;
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: unknown }).code;
  return (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === '23505' ||
    /UNIQUE constraint failed/i.test(msg) ||
    /duplicate key value/i.test(msg)
  );
}

export async function addParticipant(
  eventId: string,
  input: { name?: string; color?: string; pin?: string | null; applySavedRoutines?: boolean },
  session?: SessionPayload | null
): Promise<{ participantId: string; participantToken: string; state: EventResponseDTO }> {
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');

  let name = (input.name || '').trim().slice(0, 40);
  let requestedColor = (input.color || '').trim();
  let discordUserId: string | null = null;
  let avatarUrl: string | null = null;

  if (session) {
    const resolvedGuilds = await resolveSessionGuilds(session);
    assertGuildAccess(rawEvent, session, resolvedGuilds);
    const user = await repo.getUserById(session.userId);
    if (!user) {
      throw new ServiceError(401, 'UNAUTHENTICATED', 'User profile not found; please sign in again');
    }
    const existing = await repo.getParticipantByDiscordUser(eventId, session.userId);
    if (existing) {
      throw new ServiceError(409, 'ALREADY_JOINED', 'You have already joined this event');
    }
    discordUserId = session.userId;
    avatarUrl = user.avatar_url;
    if (!name) {
      name = (user.global_name || user.username).trim().slice(0, 40);
    }
    requestedColor = await ensureUserAccountColor(
      repo,
      user,
      resolvedGuilds.map((g) => g.id)
    );
  }

  if (!name) throw new ServiceError(400, 'MISSING_NAME');

  const existingCount = await repo.countParticipants(eventId);
  const color = requestedColor || PRESET_COLORS[existingCount % PRESET_COLORS.length];
  const pinTrimmed = input.pin ? input.pin.trim() : '';
  if (pinTrimmed && !/^\d{4}$/.test(pinTrimmed)) {
    throw new ServiceError(400, 'INVALID_PIN_FORMAT');
  }

  const participantId = nanoid(10);
  const participantToken = generateToken();
  const now = Date.now();
  const initialStatus: ParticipantStatus = rawEvent.status === 'confirmed' ? 'responded' : 'pending';

  try {
    await repo.insertParticipant({
      id: participantId,
      event_id: eventId,
      name,
      color,
      status: initialStatus,
      required_by_host: 0,
      pin_hash: pinTrimmed ? sha256(pinTrimmed) : null,
      edit_tokens_json: JSON.stringify([sha256(participantToken)]),
      manual_busy_json: '[]',
      discord_user_id: discordUserId,
      avatar_url: avatarUrl,
      created_at: now,
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new ServiceError(409, 'ALREADY_JOINED', 'You have already joined this event');
    }
    throw err;
  }

  if (session && input.applySavedRoutines) {
    const savedRoutines = await repo.getUserRoutines(session.userId);
    if (savedRoutines.length > 0) {
      const ruleRows = copyUserRoutinesToRuleRows(participantId, savedRoutines, now);
      await repo.updateParticipantAndRules(
        eventId,
        participantId,
        {
          name,
          color,
          status: initialStatus,
          required_by_host: 0,
          manual_busy_json: '[]',
        },
        ruleRows,
        now
      );
    }
  }

  if (rawEvent.status === 'confirmed') {
    await recomputeConfirmedWindowCounts(repo, rawEvent);
  }
  await repo.notifyEventUpdated(eventId);
  const viewerAuth: ViewerAuth = session ? { session } : { participantToken };
  return {
    participantId,
    participantToken,
    state: (await getSanitizedEvent(eventId, viewerAuth))!,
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
  auth: ViewerAuth,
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

  if (auth.session) {
    const resolvedGuilds = await resolveSessionGuilds(auth.session);
    assertGuildAccess(rawEvent, auth.session, resolvedGuilds);
  }

  const pRow = await repo.getParticipantById(eventId, participantId);
  if (!pRow) throw new ServiceError(404, 'PARTICIPANT_NOT_FOUND');

  const isHostViewer = isAuthorizedHost(rawEvent, auth);
  const isOwnerByDiscord = Boolean(
    auth.session && pRow.discord_user_id !== null && pRow.discord_user_id === auth.session.userId
  );
  const isOwnerByLegacyToken =
    pRow.discord_user_id === null && verifyParticipantToken(pRow.edit_tokens_json, auth.participantToken);
  const isSelf =
    isOwnerByDiscord ||
    isOwnerByLegacyToken ||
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
  const nextManualBusyArr =
    patch.manualBusy !== undefined
      ? [...new Set(patch.manualBusy.filter((k) => typeof k === 'string'))]
      : null;
  const nextManualBusy =
    nextManualBusyArr !== null ? JSON.stringify(nextManualBusyArr) : pRow.manual_busy_json;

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
      const rawStartDate =
        typeof rule.startDate === 'string' && rule.startDate.trim() ? rule.startDate.trim() : null;
      const rawEndDate =
        typeof rule.endDate === 'string' && rule.endDate.trim() ? rule.endDate.trim() : null;
      if ((rawStartDate && !ISO_DATE_RE.test(rawStartDate)) || (rawEndDate && !ISO_DATE_RE.test(rawEndDate))) {
        throw new ServiceError(
          400,
          'INVALID_ROUTINE_DATE_RANGE',
          'Routine startDate and endDate must be valid YYYY-MM-DD dates'
        );
      }
      if (rawStartDate && rawEndDate && rawEndDate < rawStartDate) {
        throw new ServiceError(
          400,
          'INVALID_ROUTINE_DATE_RANGE',
          'Routine endDate must be on or after startDate'
        );
      }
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
        start_date: rawStartDate,
        end_date: rawEndDate,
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

  if (nextManualBusyArr !== null && pRow.discord_user_id) {
    await syncManualBusyToAccount(repo, eventId, rawEvent.mode, pRow.discord_user_id, nextManualBusyArr);
  }

  if (isSelfMutation) {
    const existingTokens = parseTokenHashes(pRow.edit_tokens_json);
    if (existingTokens.length === 1 && existingTokens[0] === DISCORD_SYNC_TOKEN_MARKER) {
      await repo.updateParticipantTokens(participantId, JSON.stringify([sha256(generateToken())]));
    }
  }

  if (rawEvent.status === 'confirmed') {
    await recomputeConfirmedWindowCounts(repo, rawEvent);
  }
  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, auth))!;
}

export async function removeParticipant(
  eventId: string,
  auth: string | null | undefined | ViewerAuth,
  participantId: string
): Promise<EventResponseDTO> {
  const viewerAuth = normalizeViewerAuth(auth);
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');

  const pRow = await repo.getParticipantById(eventId, participantId);
  if (!pRow) throw new ServiceError(404, 'PARTICIPANT_NOT_FOUND');

  const isHostViewer = isAuthorizedHost(rawEvent, viewerAuth);
  const isOwnerByDiscord = Boolean(
    viewerAuth.session && pRow.discord_user_id !== null && pRow.discord_user_id === viewerAuth.session.userId
  );
  const isOwnerByLegacyToken =
    pRow.discord_user_id === null && verifyParticipantToken(pRow.edit_tokens_json, viewerAuth.participantToken);
  const isSelf = isOwnerByDiscord || isOwnerByLegacyToken;

  if (!isHostViewer && !isSelf) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }
  if (participantId === rawEvent.host_participant_id) {
    throw new ServiceError(400, 'CANNOT_REMOVE_HOST');
  }

  if (pRow.discord_user_id) {
    await syncManualBusyToAccount(repo, eventId, rawEvent.mode, pRow.discord_user_id, []);
  }
  await repo.deleteParticipant(eventId, participantId, Date.now());
  if (rawEvent.status === 'confirmed') {
    await recomputeConfirmedWindowCounts(repo, rawEvent);
  }
  await repo.notifyEventUpdated(eventId);
  return (await getSanitizedEvent(eventId, viewerAuth))!;
}

export async function deleteEvent(
  eventId: string,
  auth: string | null | undefined | ViewerAuth
): Promise<void> {
  const viewerAuth = normalizeViewerAuth(auth);
  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent) throw new ServiceError(404, 'EVENT_NOT_FOUND');
  if (!isAuthorizedHost(rawEvent, viewerAuth)) {
    throw new ServiceError(403, 'FORBIDDEN_HOST');
  }

  if (rawEvent.discord_guild_id && rawEvent.discord_scheduled_event_id && isDiscordBotConfigured()) {
    try {
      await deleteScheduledEvent(rawEvent.discord_guild_id, rawEvent.discord_scheduled_event_id);
    } catch (err) {
      console.warn('Best-effort Discord scheduled event deletion failed:', err);
    }
  }

  const participants = await repo.getParticipantsByEventId(eventId);
  const discordUserIds = [
    ...new Set(participants.map((p) => p.discord_user_id).filter((uid): uid is string => Boolean(uid))),
  ];
  if (discordUserIds.length > 0) {
    const blocks = await repo.getUserBusyBlocksByUserIds(discordUserIds);
    const prefix = `${EVSYNC_PREFIX}${eventId}:`;
    const deleteByUser = new Map<string, string[]>();
    for (const b of blocks) {
      if (b.id.startsWith(prefix)) {
        if (!deleteByUser.has(b.user_id)) deleteByUser.set(b.user_id, []);
        deleteByUser.get(b.user_id)!.push(b.id);
      }
    }
    for (const [uid, ids] of deleteByUser.entries()) {
      await repo.syncUserBusyBlocksBatch(uid, ids, []);
    }
  }

  await repo.deleteEvent(eventId);
}

export const DISCORD_SYNC_TOKEN_MARKER = 'discord_interested_sync';
const DISCORD_AUTO_SYNC_TTL_MS = 60_000;
const lastDiscordSyncByEvent = new Map<string, number>();

export function resetDiscordSyncCacheForTests(): void {
  lastDiscordSyncByEvent.clear();
}

export interface DiscordInterestedSyncResult {
  skipped: boolean;
  added: number;
  removed: number;
  upgraded: number;
  interestedCount: number;
}

async function recomputeConfirmedWindowCounts(repo: EventRepository, rawEvent: EventRow): Promise<void> {
  if (rawEvent.status !== 'confirmed' || !rawEvent.confirmed_json) return;
  const confirmed = safeParseJson<ConfirmedWindow | null>(rawEvent.confirmed_json, null);
  if (!confirmed || !Array.isArray(confirmed.keys) || confirmed.keys.length === 0) return;

  const fullState = await buildSanitizedEvent(repo, rawEvent, {});
  const responded = fullState.participants.filter((p) => p.status === 'responded');
  const busyNames: string[] = [];

  for (const p of responded) {
    const busyHere = confirmed.keys.some(
      (k) => getParticipantCellInfo(rawEvent.mode, p, k, p.id, 'Busy', 'Recurring').isBusy
    );
    if (busyHere) busyNames.push(p.name);
  }

  const nextFreeCount = responded.length - busyNames.length;
  const nextRespondedCount = responded.length;
  if (
    confirmed.freeCount === nextFreeCount &&
    confirmed.respondedCount === nextRespondedCount &&
    confirmed.busyNames.join(',') === busyNames.join(',')
  ) {
    return;
  }

  const nextConfirmed: ConfirmedWindow = {
    ...confirmed,
    freeCount: nextFreeCount,
    respondedCount: nextRespondedCount,
    busyNames,
  };
  await repo.updateEventConfirmed(
    rawEvent.id,
    'confirmed',
    JSON.stringify(nextConfirmed),
    Date.now()
  );
}

/**
 * Sync users who clicked "Interested" on the linked Discord Scheduled Event into
 * SyncSlot participants. Adding/removing sync-only users automatically updates
 * confirmed busy blocking across other events and the group calendar.
 */
export async function syncDiscordInterestedUsers(
  eventId: string,
  options?: { force?: boolean; silent?: boolean }
): Promise<DiscordInterestedSyncResult> {
  const emptyResult: DiscordInterestedSyncResult = {
    skipped: true,
    added: 0,
    removed: 0,
    upgraded: 0,
    interestedCount: 0,
  };

  if (!isDiscordBotConfigured()) {
    return emptyResult;
  }

  const repo = await getRepo();
  const rawEvent = await repo.getEventById(eventId);
  if (!rawEvent || !rawEvent.discord_guild_id || !rawEvent.discord_scheduled_event_id) {
    return emptyResult;
  }

  const now = Date.now();
  const lastSync = lastDiscordSyncByEvent.get(eventId) ?? 0;
  if (!options?.force && now - lastSync < DISCORD_AUTO_SYNC_TTL_MS) {
    return emptyResult;
  }
  lastDiscordSyncByEvent.set(eventId, now);

  let interestedUsers;
  try {
    interestedUsers = await listScheduledEventUsers(
      rawEvent.discord_guild_id,
      rawEvent.discord_scheduled_event_id
    );
  } catch (err) {
    if (options?.silent) {
      console.warn('Silent Discord Interested sync failed:', err);
      return emptyResult;
    }
    if (err instanceof DiscordApiError && err.status === 404) {
      throw new ServiceError(
        404,
        'DISCORD_EVENT_NOT_FOUND',
        'The linked Discord event was not found'
      );
    }
    throw err;
  }

  const existingParticipants = await repo.getParticipantsByEventId(eventId);
  const byDiscordId = new Map<string, ParticipantRow>();
  for (const p of existingParticipants) {
    if (p.discord_user_id) {
      byDiscordId.set(p.discord_user_id, p);
    }
  }

  const interestedIds = new Set(interestedUsers.map((u) => u.id));
  let added = 0;
  let removed = 0;
  let upgraded = 0;
  let count = existingParticipants.length;

  for (const u of interestedUsers) {
    const displayName =
      (u.nick || u.globalName || u.username).trim().slice(0, 40) || u.username;

    let userRow = await repo.getUserById(u.id);
    if (!userRow) {
      userRow = await repo.upsertUser({
        id: u.id,
        username: u.username,
        global_name: u.globalName,
        avatar_url: u.avatarUrl,
        guilds_json: JSON.stringify([
          {
            id: rawEvent.discord_guild_id,
            name: rawEvent.discord_guild_name || 'Discord Server',
            icon: null,
            permissions: '0',
          },
        ]),
      });
    }

    const existing = byDiscordId.get(u.id);
    const [savedRoutines, savedBusyBlocks] = await Promise.all([
      repo.getUserRoutines(u.id),
      repo.getUserBusyBlocks(u.id),
    ]);
    const hasPersonalBusy =
      savedRoutines.some(
        (r) =>
          r.enabled === 1 &&
          (!r.start_date || r.start_date <= rawEvent.search_end) &&
          (!r.end_date || r.end_date >= rawEvent.search_start)
      ) ||
      savedBusyBlocks.some(
        (b) => b.date_end >= rawEvent.search_start && b.date_start <= rawEvent.search_end
      );

    if (!existing) {
      const participantId = nanoid(10);
      const color = await ensureUserAccountColor(repo, userRow, [rawEvent.discord_guild_id]);
      const nextStatus: ParticipantStatus =
        rawEvent.status === 'confirmed' || hasPersonalBusy ? 'responded' : 'pending';
      const ruleRows = copyUserRoutinesToRuleRows(participantId, savedRoutines, Date.now());
      try {
        await repo.insertParticipant({
          id: participantId,
          event_id: eventId,
          name: displayName,
          color,
          status: nextStatus,
          required_by_host: 0,
          pin_hash: null,
          edit_tokens_json: JSON.stringify([DISCORD_SYNC_TOKEN_MARKER]),
          manual_busy_json: '[]',
          discord_user_id: u.id,
          avatar_url: u.avatarUrl,
          created_at: Date.now(),
        });
        if (ruleRows.length > 0) {
          await repo.updateParticipantAndRules(
            eventId,
            participantId,
            {
              name: displayName,
              color,
              status: nextStatus,
              required_by_host: 0,
              manual_busy_json: '[]',
            },
            ruleRows,
            Date.now()
          );
        }
        added += 1;
        count += 1;
      } catch (err) {
        if (!isUniqueConstraintError(err)) throw err;
      }
    } else {
      const tokens = parseTokenHashes(existing.edit_tokens_json);
      const isSyncOnly = tokens.length === 1 && tokens[0] === DISCORD_SYNC_TOKEN_MARKER;
      if (isSyncOnly) {
        const existingRules = await repo.getRulesByParticipantIds([existing.id]);
        const normalizeRuleSig = (r: {
          label: string;
          days_json: string;
          start_min: number;
          end_min: number;
          is_public_label: number;
          enabled: number;
          exceptions_json?: string;
          start_date?: string | null;
          end_date?: string | null;
        }) =>
          `${r.label}|${r.days_json}|${r.start_min}|${r.end_min}|${r.is_public_label}|${r.enabled}|${
            r.exceptions_json ?? '[]'
          }|${r.start_date ?? ''}|${r.end_date ?? ''}`;
        const existingSig = existingRules.map(normalizeRuleSig).join(';;');
        const savedSig = savedRoutines.map(normalizeRuleSig).join(';;');
        const targetStatus: ParticipantStatus =
          rawEvent.status === 'confirmed' || hasPersonalBusy ? 'responded' : existing.status;

        if (existingSig !== savedSig || targetStatus !== existing.status) {
          const ruleRows = copyUserRoutinesToRuleRows(existing.id, savedRoutines, Date.now());
          await repo.updateParticipantAndRules(
            eventId,
            existing.id,
            {
              name: existing.name,
              color: existing.color,
              status: targetStatus,
              required_by_host: existing.required_by_host,
              manual_busy_json: existing.manual_busy_json,
            },
            ruleRows,
            Date.now()
          );
          upgraded += 1;
        }
      } else if (rawEvent.status === 'confirmed' && existing.status === 'pending') {
        await repo.updateParticipantAndRules(
          eventId,
          existing.id,
          {
            name: existing.name,
            color: existing.color,
            status: 'responded',
            required_by_host: existing.required_by_host,
            manual_busy_json: existing.manual_busy_json,
          },
          undefined,
          Date.now()
        );
        upgraded += 1;
      }
    }
  }

  for (const p of existingParticipants) {
    if (!p.discord_user_id) continue;
    if (p.id === rawEvent.host_participant_id) continue;
    if (interestedIds.has(p.discord_user_id)) continue;

    const tokens = parseTokenHashes(p.edit_tokens_json);
    const manualBusy = safeParseJson<string[]>(p.manual_busy_json, []);
    if (
      tokens.length === 1 &&
      tokens[0] === DISCORD_SYNC_TOKEN_MARKER &&
      manualBusy.length === 0
    ) {
      await repo.deleteParticipant(eventId, p.id, Date.now());
      removed += 1;
    }
  }

  if (added > 0 || removed > 0 || upgraded > 0) {
    await recomputeConfirmedWindowCounts(repo, rawEvent);
    await repo.notifyEventUpdated(eventId);
  }

  return {
    skipped: false,
    added,
    removed,
    upgraded,
    interestedCount: interestedUsers.length,
  };
}

export async function getAllUserBusyBlocksIncludingEvents(
  userId: string,
  viewerGuildIds: string[]
): Promise<UserBusyBlockDTO[]> {
  const repo = await getRepo();
  const manualRows = await repo.getUserBusyBlocks(userId);
  const manualBlocksMap = new Map<string, UserBusyBlockRow[]>([[userId, manualRows]]);
  const confirmedMap = await getConfirmedEventBusyBlocksByUser({
    repo,
    userIds: [userId],
    viewerUserId: userId,
    viewerGuildIds,
    manualBusyBlocksByUser: manualBlocksMap,
  });

  const manualDtos: UserBusyBlockDTO[] = manualRows.map((row) => ({
    ...toUserBusyBlockDTO(row),
    source: 'manual' as const,
  }));
  const confirmedDtos = confirmedMap.get(userId) || [];

  return [...manualDtos, ...confirmedDtos].sort((a, b) => {
    if (a.dateStart !== b.dateStart) return a.dateStart.localeCompare(b.dateStart);
    const aMin = a.startMin ?? -1;
    const bMin = b.startMin ?? -1;
    if (aMin !== bMin) return aMin - bMin;
    return a.createdAt - b.createdAt;
  });
}

export async function removeSyncedEventBusyBlock(userId: string, blockId: string): Promise<void> {
  const repo = await getRepo();
  const blocks = await repo.getUserBusyBlocks(userId);
  const target = blocks.find((b) => b.id === blockId);

  await repo.deleteUserBusyBlock(userId, blockId);

  if (target && blockId.startsWith(EVSYNC_PREFIX)) {
    const eventId = blockId.slice(EVSYNC_PREFIX.length).split(':')[0];
    if (!eventId) return;
    const rawEvent = await repo.getEventById(eventId);
    if (!rawEvent) return;
    const pRow = await repo.getParticipantByDiscordUser(eventId, userId);
    if (!pRow) return;

    const targetDto = toUserBusyBlockDTO(target);
    const manualBusy = safeParseJson<string[]>(pRow.manual_busy_json, []);
    const filtered = manualBusy.filter((k) => {
      const { dateStr, minute } = parseCellKey(rawEvent.mode, k);
      return !busyBlockCoversCell(rawEvent.mode, targetDto, dateStr, minute);
    });

    if (filtered.length !== manualBusy.length) {
      await repo.updateParticipantAndRules(
        eventId,
        pRow.id,
        {
          name: pRow.name,
          color: pRow.color,
          status: pRow.status,
          required_by_host: pRow.required_by_host,
          manual_busy_json: JSON.stringify(filtered),
        },
        undefined,
        Date.now()
      );
      if (rawEvent.status === 'confirmed') {
        await recomputeConfirmedWindowCounts(repo, rawEvent);
      }
      await repo.notifyEventUpdated(eventId);
    }
  }
}

export async function markUserDayFree(
  userId: string,
  dateStr: string
): Promise<{ clearedBlocksCount: number; exemptedRoutinesCount: number }> {
  const repo = await getRepo();
  const blocks = await repo.getUserBusyBlocks(userId);
  const overlapping = blocks.filter((b) => dateStr >= b.date_start && dateStr <= b.date_end);
  let clearedBlocksCount = 0;

  for (const b of overlapping) {
    clearedBlocksCount += 1;
    if (b.id.startsWith(EVSYNC_PREFIX)) {
      if (b.date_start === b.date_end) {
        await removeSyncedEventBusyBlock(userId, b.id);
      } else {
        const eventId = b.id.slice(EVSYNC_PREFIX.length).split(':')[0];
        const rawEvent = eventId ? await repo.getEventById(eventId) : undefined;
        const pRow = eventId ? await repo.getParticipantByDiscordUser(eventId, userId) : undefined;
        if (rawEvent && pRow) {
          const manualBusy = safeParseJson<string[]>(pRow.manual_busy_json, []);
          const filtered = manualBusy.filter((k) => parseCellKey(rawEvent.mode, k).dateStr !== dateStr);
          await repo.updateParticipantAndRules(
            eventId,
            pRow.id,
            {
              name: pRow.name,
              color: pRow.color,
              status: pRow.status,
              required_by_host: pRow.required_by_host,
              manual_busy_json: JSON.stringify(filtered),
            },
            undefined,
            Date.now()
          );
          await syncManualBusyToAccount(repo, eventId, rawEvent.mode, userId, filtered);
          if (rawEvent.status === 'confirmed') {
            await recomputeConfirmedWindowCounts(repo, rawEvent);
          }
          await repo.notifyEventUpdated(eventId);
        } else {
          await repo.deleteUserBusyBlock(userId, b.id);
        }
      }
    } else {
      await repo.deleteUserBusyBlock(userId, b.id);
      if (b.date_start < dateStr) {
        await repo.insertUserBusyBlock({
          id: nanoid(10),
          user_id: userId,
          date_start: b.date_start,
          date_end: addDays(dateStr, -1),
          start_min: b.start_min,
          end_min: b.end_min,
          label: b.label,
          is_public_label: b.is_public_label,
          created_at: b.created_at,
        });
      }
      if (b.date_end > dateStr) {
        await repo.insertUserBusyBlock({
          id: nanoid(10),
          user_id: userId,
          date_start: addDays(dateStr, 1),
          date_end: b.date_end,
          start_min: b.start_min,
          end_min: b.end_min,
          label: b.label,
          is_public_label: b.is_public_label,
          created_at: b.created_at + 1,
        });
      }
    }
  }

  const routines = await repo.getUserRoutines(userId);
  const wd = getWeekdayMon0(dateStr);
  let routinesChanged = false;
  let exemptedRoutinesCount = 0;

  const updatedRoutines: UserRoutineRow[] = routines.map((r) => {
    const days = safeParseJson<number[]>(r.days_json, []);
    const inPeriod =
      (!r.start_date || dateStr >= r.start_date) &&
      (!r.end_date || dateStr <= r.end_date);
    if (r.enabled === 1 && days.includes(wd) && inPeriod) {
      const exceptions = safeParseJson<string[]>(r.exceptions_json, []);
      if (!exceptions.includes(dateStr)) {
        routinesChanged = true;
        exemptedRoutinesCount += 1;
        return {
          ...r,
          exceptions_json: JSON.stringify([...exceptions, dateStr].sort()),
        };
      }
    }
    return r;
  });

  if (routinesChanged) {
    await saveUserRoutines(userId, updatedRoutines);
  }

  return { clearedBlocksCount, exemptedRoutinesCount };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeDaysKey(daysJson: string): string {
  const parsed = safeParseJson<number[]>(daysJson, []);
  return [
    ...new Set(parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
  ]
    .sort((a, b) => a - b)
    .join(',');
}

function routineExactSig(r: {
  label: string;
  days_json: string;
  start_min: number;
  end_min: number;
}): string {
  return `${r.label.trim()}|${normalizeDaysKey(r.days_json)}|${r.start_min}|${r.end_min}`;
}

function findMatchingRoutineForEventRule(
  entry: Pick<PollingParticipantRules, 'eventMode' | 'dayStartMin' | 'dayEndMin'>,
  rule: RuleRow,
  routines: UserRoutineRow[]
): UserRoutineRow | undefined {
  const ruleLabel = rule.label.trim();
  const ruleDaysKey = normalizeDaysKey(rule.days_json);

  const exact = routines.find(
    (r) =>
      r.label.trim() === ruleLabel &&
      normalizeDaysKey(r.days_json) === ruleDaysKey &&
      r.start_min === rule.start_min &&
      r.end_min === rule.end_min
  );
  if (exact) return exact;

  if (entry.eventMode === 'dateOnly') {
    return routines.find(
      (r) =>
        r.label.trim() === ruleLabel &&
        normalizeDaysKey(r.days_json) === ruleDaysKey
    );
  }

  return routines.find((r) => {
    if (r.label.trim() !== ruleLabel || normalizeDaysKey(r.days_json) !== ruleDaysKey) {
      return false;
    }
    const clampedStart = Math.max(
      entry.dayStartMin,
      Math.min(entry.dayEndMin - SLOT_STEP_MIN, r.start_min)
    );
    const clampedEnd = Math.max(
      clampedStart + SLOT_STEP_MIN,
      Math.min(entry.dayEndMin, r.end_min)
    );
    return clampedStart === rule.start_min && clampedEnd === rule.end_min;
  });
}

/**
 * Replaces a user's Account Routines and propagates date-level exception adds/removals
 * to matching rules on active polling events while preserving per-slot and confirmed snapshots.
 */
export async function saveUserRoutines(
  userId: string,
  nextRoutines: UserRoutineRow[]
): Promise<UserRoutineRow[]> {
  const repo = await getRepo();
  const previousRoutines = await repo.getUserRoutines(userId);
  const savedRoutines = await repo.replaceUserRoutines(userId, nextRoutines);

  const prevById = new Map<string, UserRoutineRow>();
  const prevBySig = new Map<string, UserRoutineRow>();
  for (const prev of previousRoutines) {
    prevById.set(prev.id, prev);
    const sig = routineExactSig(prev);
    if (!prevBySig.has(sig)) prevBySig.set(sig, prev);
  }

  const diffByRoutineId = new Map<
    string,
    { nextDates: Set<string>; removedDates: Set<string> }
  >();
  for (const nextRoutine of savedRoutines) {
    const nextSig = routineExactSig(nextRoutine);
    const byId = prevById.get(nextRoutine.id);
    const prevRoutine =
      byId && routineExactSig(byId) === nextSig
        ? byId
        : prevBySig.get(nextSig);

    const prevDates = new Set(
      safeParseJson<string[]>(prevRoutine?.exceptions_json, []).filter((d) => ISO_DATE_RE.test(d))
    );
    const nextDates = new Set(
      safeParseJson<string[]>(nextRoutine.exceptions_json, []).filter((d) => ISO_DATE_RE.test(d))
    );
    const removedDates = new Set<string>();
    for (const d of prevDates) {
      if (!nextDates.has(d)) removedDates.add(d);
    }
    diffByRoutineId.set(nextRoutine.id, { nextDates, removedDates });
  }

  const pollingEntries = await repo.getPollingParticipantRulesByDiscordUser(userId);
  const updates: Array<{
    ruleId: string;
    exceptionsJson: string;
    startDate?: string | null;
    endDate?: string | null;
  }> = [];
  const touchedEventIdSet = new Set<string>();

  for (const entry of pollingEntries) {
    for (const rule of entry.rules) {
      const matchedNext = findMatchingRoutineForEventRule(entry, rule, savedRoutines);
      if (!matchedNext) continue;

      const diff = diffByRoutineId.get(matchedNext.id);
      if (!diff) continue;

      const currentExceptions = safeParseJson<string[]>(rule.exceptions_json, []);
      const retained = currentExceptions.filter(
        (ex) => !(ISO_DATE_RE.test(ex) && diff.removedDates.has(ex))
      );
      const merged = [...new Set([...retained, ...diff.nextDates])].sort();
      const currentNormalized = [...new Set(currentExceptions)].sort();

      const nextStartDate = matchedNext.start_date ?? null;
      const nextEndDate = matchedNext.end_date ?? null;
      const periodChanged =
        (rule.start_date ?? null) !== nextStartDate || (rule.end_date ?? null) !== nextEndDate;

      if (JSON.stringify(currentNormalized) !== JSON.stringify(merged) || periodChanged) {
        updates.push({
          ruleId: rule.id,
          exceptionsJson: JSON.stringify(merged),
          startDate: nextStartDate,
          endDate: nextEndDate,
        });
        touchedEventIdSet.add(entry.eventId);
      }
    }
  }

  if (updates.length > 0) {
    const touchedEventIds = [...touchedEventIdSet];
    await repo.updateRuleExceptions(updates, touchedEventIds, Date.now());
    await Promise.all(touchedEventIds.map((id) => repo.notifyEventUpdated(id)));
  }

  return savedRoutines;
}
