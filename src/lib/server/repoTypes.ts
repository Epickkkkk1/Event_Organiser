import type { DurationMode, EventMode, EventStatus, ParticipantStatus, ViewMode } from '../types';

export interface UserRow {
  id: string;
  username: string;
  global_name: string | null;
  avatar_url: string | null;
  default_color: string | null;
  guilds_json: string;
  created_at: number;
  updated_at: number;
}

export interface UserRoutineRow {
  id: string;
  user_id: string;
  label: string;
  days_json: string;
  start_min: number;
  end_min: number;
  is_public_label: number;
  enabled: number;
  exceptions_json?: string;
  start_date?: string | null;
  end_date?: string | null;
  created_at: number;
}

export interface UserBusyBlockRow {
  id: string;
  user_id: string;
  date_start: string;
  date_end: string;
  start_min: number | null;
  end_min: number | null;
  label: string;
  is_public_label: number;
  created_at: number;
}

export interface EventRow {
  id: string;
  host_token_hash: string;
  host_participant_id: string;
  host_user_id: string | null;
  discord_guild_id: string | null;
  discord_guild_name: string | null;
  restrict_to_guild: number;
  discord_channel_id: string | null;
  discord_announcement_message_id: string | null;
  discord_scheduled_event_id: string | null;
  discord_event_url: string | null;
  title: string;
  mode: EventMode;
  status: EventStatus;
  search_start: string;
  search_end: string;
  day_start_min: number;
  day_end_min: number;
  duration_mode: DurationMode;
  duration_value: number;
  location: string;
  description: string;
  deadline: string | null;
  view_mode_override: ViewMode | null;
  confirmed_json: string | null;
  created_at: number;
  updated_at: number;
}

export interface ParticipantRow {
  id: string;
  event_id: string;
  name: string;
  color: string;
  status: ParticipantStatus;
  required_by_host: number;
  pin_hash: string | null;
  edit_tokens_json: string;
  manual_busy_json: string;
  discord_user_id: string | null;
  avatar_url: string | null;
  created_at: number;
}

export interface RuleRow {
  id: string;
  participant_id: string;
  label: string;
  days_json: string;
  start_min: number;
  end_min: number;
  is_public_label: number;
  enabled: number;
  exceptions_json: string;
  start_date?: string | null;
  end_date?: string | null;
  created_at: number;
}

export interface PollingParticipantRules {
  eventId: string;
  eventMode: EventMode;
  dayStartMin: number;
  dayEndMin: number;
  participantId: string;
  rules: RuleRow[];
}

export interface EventRepository {
  insertEventAndHost(eventRow: EventRow, hostParticipantRow: ParticipantRow): Promise<void>;
  getEventById(eventId: string): Promise<EventRow | undefined>;
  getParticipantsByEventId(eventId: string): Promise<ParticipantRow[]>;
  getParticipantById(eventId: string, participantId: string): Promise<ParticipantRow | undefined>;
  getParticipantByDiscordUser(eventId: string, discordUserId: string): Promise<ParticipantRow | undefined>;
  getRulesByParticipantIds(participantIds: string[]): Promise<RuleRow[]>;
  countParticipants(eventId: string): Promise<number>;
  updateEventRow(
    eventId: string,
    fields: {
      title: string;
      location: string;
      description: string;
      search_start: string;
      search_end: string;
      day_start_min: number;
      day_end_min: number;
      duration_mode: DurationMode;
      duration_value: number;
      deadline: string | null;
      view_mode_override: ViewMode | null;
      discord_guild_id?: string | null;
      discord_guild_name?: string | null;
      restrict_to_guild?: number;
      discord_channel_id?: string | null;
      updated_at: number;
    }
  ): Promise<void>;
  updateEventDiscordMeta(
    eventId: string,
    patch: {
      discord_guild_id?: string | null;
      discord_guild_name?: string | null;
      discord_channel_id?: string | null;
      discord_announcement_message_id?: string | null;
      discord_scheduled_event_id?: string | null;
      discord_event_url?: string | null;
    },
    updatedAt?: number
  ): Promise<void>;
  updateEventConfirmed(
    eventId: string,
    status: EventStatus,
    confirmedJson: string | null,
    updatedAt: number
  ): Promise<void>;
  deleteEvent(eventId: string): Promise<void>;
  insertParticipant(row: ParticipantRow): Promise<void>;
  updateParticipantTokens(participantId: string, editTokensJson: string): Promise<void>;
  updateParticipantAndRules(
    eventId: string,
    participantId: string,
    participantPatch: {
      name: string;
      color: string;
      status: ParticipantStatus;
      required_by_host: number;
      manual_busy_json: string;
    },
    newRules: RuleRow[] | undefined,
    updatedAt: number
  ): Promise<void>;
  deleteParticipant(eventId: string, participantId: string, updatedAt: number): Promise<void>;
  notifyEventUpdated(eventId: string): Promise<void>;

  upsertUser(user: {
    id: string;
    username: string;
    global_name: string | null;
    avatar_url: string | null;
    default_color?: string | null;
    guilds_json?: string;
    created_at?: number;
    updated_at?: number;
  }): Promise<UserRow>;
  getUserById(userId: string): Promise<UserRow | undefined>;
  updateUserDefaultColor(userId: string, defaultColor: string | null, updatedAt?: number): Promise<void>;
  updateParticipantColorByDiscordUser(
    discordUserId: string,
    color: string,
    updatedAt?: number
  ): Promise<string[]>;
  getUserRoutines(userId: string): Promise<UserRoutineRow[]>;
  getUserRoutinesByUserIds(userIds: string[]): Promise<UserRoutineRow[]>;
  replaceUserRoutines(userId: string, routines: UserRoutineRow[]): Promise<UserRoutineRow[]>;
  getPollingParticipantRulesByDiscordUser(discordUserId: string): Promise<PollingParticipantRules[]>;
  updateRuleExceptions(
    updates: Array<{
      ruleId: string;
      exceptionsJson: string;
      startDate?: string | null;
      endDate?: string | null;
    }>,
    eventIds: string[],
    updatedAt: number
  ): Promise<void>;
  getUserBusyBlocks(userId: string): Promise<UserBusyBlockRow[]>;
  getUserBusyBlocksByUserIds(userIds: string[]): Promise<UserBusyBlockRow[]>;
  insertUserBusyBlock(row: UserBusyBlockRow): Promise<UserBusyBlockRow>;
  deleteUserBusyBlock(userId: string, blockId: string): Promise<void>;
  syncUserBusyBlocksBatch(
    userId: string,
    deleteIds: string[],
    insertRows: UserBusyBlockRow[]
  ): Promise<void>;
  listUsersSharingGuilds(userId: string, guildIds: string[]): Promise<UserRow[]>;
  listEventsForUser(userId: string, guildIds: string[]): Promise<EventRow[]>;
  listEventsByGuild(guildId: string): Promise<EventRow[]>;
  listConfirmedEventsForUserIds(userIds: string[]): Promise<EventRow[]>;
}
