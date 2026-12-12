import { formatDateSpan, formatDeadline, formatMinutes, parseHktDateTimeMs, SLOT_STEP_MIN } from '../dates';
import type { ConfirmedWindow, EventDTO } from '../types';

export const DISCORD_API_BASE = 'https://discord.com/api/v10';
export const SYNCSLOT_EMBED_COLOR = 0x0f766e;

export interface DiscordBotGuild {
  id: string;
  name: string;
  icon: string | null;
}

export interface DiscordChannelSummary {
  id: string;
  name: string;
}

export interface DiscordGuildChannelsResult {
  textChannels: DiscordChannelSummary[];
  voiceChannels: DiscordChannelSummary[];
}

export interface DiscordScheduledEventSummary {
  id: string;
  guildId: string;
  name: string;
  description: string;
  scheduledStartTime: string;
  scheduledEndTime: string | null;
  status: number;
  entityType: number;
  userCount: number | null;
  url: string;
}

export interface DiscordInterestedUser {
  id: string;
  username: string;
  globalName: string | null;
  nick: string | null;
  avatarUrl: string;
}

export class DiscordApiError extends Error {
  status: number;
  code: number | string;
  details?: unknown;

  constructor(status: number, code: number | string, message: string, details?: unknown) {
    super(message);
    this.name = 'DiscordApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Check whether a Discord bot token is configured in the server environment. */
export function isDiscordBotConfigured(): boolean {
  return Boolean(process.env.DISCORD_BOT_TOKEN?.trim());
}

function getBotTokenOrThrow(): string {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!token) {
    throw new DiscordApiError(
      503,
      'DISCORD_BOT_NOT_CONFIGURED',
      'DISCORD_BOT_TOKEN is not configured'
    );
  }
  return token;
}

async function discordBotRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getBotTokenOrThrow();
  const headers: Record<string, string> = {
    Authorization: `Bot ${token}`,
  };
  if (init?.body) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${DISCORD_API_BASE}${path}`, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const errObj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const msg =
      typeof errObj?.message === 'string' && errObj.message.trim()
        ? `Discord API error (${res.status}): ${errObj.message}`
        : `Discord API error (${res.status})`;
    const code =
      typeof errObj?.code === 'number' || typeof errObj?.code === 'string'
        ? errObj.code
        : 'DISCORD_API_ERROR';
    throw new DiscordApiError(res.status, code, msg, parsed);
  }

  return parsed as T;
}

function buildEventUrl(appBaseUrl: string, eventId: string): string {
  const base = appBaseUrl.replace(/\/+$/, '');
  return `${base}/e/${eventId}`;
}

/** Convert a ConfirmedWindow into deterministic UTC timestamps from HKT (UTC+8) with end > start. */
export function resolveConfirmedTimestamps(confirmed: ConfirmedWindow): {
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
  startUnix: number;
  endUnix: number;
} {
  let startMs: number;
  let endMs: number;

  if (confirmed.startMin !== null && confirmed.endMin !== null) {
    startMs = parseHktDateTimeMs(confirmed.dateStart, confirmed.startMin);
    endMs = parseHktDateTimeMs(confirmed.dateEnd, confirmed.endMin);
    if (endMs <= startMs) {
      endMs = startMs + SLOT_STEP_MIN * 60_000;
    }
  } else {
    startMs = parseHktDateTimeMs(confirmed.dateStart, 0);
    endMs = parseHktDateTimeMs(confirmed.dateEnd, 23 * 60 + 59);
    if (endMs <= startMs) {
      endMs = startMs + 24 * 60 * 60_000;
    }
  }

  return {
    startMs,
    endMs,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    startUnix: Math.floor(startMs / 1000),
    endUnix: Math.floor(endMs / 1000),
  };
}

/** List Discord guilds the configured bot belongs to. */
export async function listBotGuilds(): Promise<DiscordBotGuild[]> {
  const raw = await discordBotRequest<
    Array<{ id?: string; name?: string; icon?: string | null }>
  >('/users/@me/guilds');

  if (!Array.isArray(raw)) return [];
  return raw
    .filter((g) => g && typeof g.id === 'string' && g.id.length > 0)
    .map((g) => ({
      id: g.id!,
      name: typeof g.name === 'string' ? g.name : 'Server',
      icon: g.icon ?? null,
    }));
}

/** List text (type 0) and voice (type 2) channels for a guild. */
export async function listGuildChannels(guildId: string): Promise<DiscordGuildChannelsResult> {
  const raw = await discordBotRequest<
    Array<{ id?: string; name?: string; type?: number; position?: number }>
  >(`/guilds/${encodeURIComponent(guildId)}/channels`);

  if (!Array.isArray(raw)) {
    return { textChannels: [], voiceChannels: [] };
  }

  const sorted = [...raw]
    .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string')
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  const textChannels: DiscordChannelSummary[] = [];
  const voiceChannels: DiscordChannelSummary[] = [];

  for (const ch of sorted) {
    if (ch.type === 0) {
      textChannels.push({ id: ch.id!, name: ch.name! });
    } else if (ch.type === 2) {
      voiceChannels.push({ id: ch.id!, name: ch.name! });
    }
  }

  return { textChannels, voiceChannels };
}

/** Post or update a polling announcement embed with a Link button in a Discord text channel. */
export async function postOrUpdatePollAnnouncement(params: {
  channelId: string;
  messageId?: string | null;
  event: EventDTO;
  appBaseUrl: string;
  respondedCount: number;
  totalCount: number;
}): Promise<{ id: string; channelId: string }> {
  const { channelId, messageId, event, appBaseUrl, respondedCount, totalCount } = params;
  const eventUrl = buildEventUrl(appBaseUrl, event.id);

  const dateSpan = formatDateSpan(event.searchStart, event.searchEnd, 'en', true);
  const windowValue =
    event.mode === 'timeSlot'
      ? `${dateSpan} (${formatMinutes(event.dayStartMin)}–${formatMinutes(event.dayEndMin)} HKT)`
      : dateSpan;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Window', value: windowValue, inline: true },
    { name: 'Responses', value: `${respondedCount}/${totalCount} responded`, inline: true },
    {
      name: 'Status',
      value: event.status === 'confirmed' ? 'Confirmed' : 'Polling',
      inline: true,
    },
  ];

  if (event.location) {
    fields.push({ name: 'Location', value: event.location.slice(0, 1024), inline: true });
  }
  if (event.deadline) {
    fields.push({ name: 'Deadline', value: `${formatDeadline(event.deadline, 'en')} HKT`, inline: true });
  }

  const embed: Record<string, unknown> = {
    title: event.title.slice(0, 256),
    url: eventUrl,
    color: SYNCSLOT_EMBED_COLOR,
    fields,
    footer: { text: `Hosted by ${event.hostName} · SyncSlot` },
  };

  if (event.description) {
    embed.description = event.description.slice(0, 4096);
  }

  const payload = {
    embeds: [embed],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 5,
            label: 'Open Poll in SyncSlot',
            url: eventUrl,
          },
        ],
      },
    ],
  };

  const path = messageId
    ? `/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`
    : `/channels/${encodeURIComponent(channelId)}/messages`;

  const res = await discordBotRequest<{ id: string; channel_id?: string }>(path, {
    method: messageId ? 'PATCH' : 'POST',
    body: JSON.stringify(payload),
  });

  return {
    id: res.id,
    channelId: res.channel_id || channelId,
  };
}

/** Create or update a native Discord Guild Scheduled Event for a confirmed SyncSlot event. */
export async function createOrUpdateScheduledEvent(params: {
  guildId: string;
  scheduledEventId?: string | null;
  event: EventDTO;
  confirmed: ConfirmedWindow;
  voiceChannelId?: string | null;
  appBaseUrl: string;
}): Promise<{ id: string; url: string }> {
  const { guildId, scheduledEventId, event, confirmed, voiceChannelId, appBaseUrl } = params;
  const eventUrl = buildEventUrl(appBaseUrl, event.id);
  const { startIso, endIso } = resolveConfirmedTimestamps(confirmed);

  const descriptionParts = [event.description.trim(), `SyncSlot: ${eventUrl}`].filter(Boolean);
  const description = descriptionParts.join('\n\n').slice(0, 1000);

  const basePayload: Record<string, unknown> = {
    name: event.title.slice(0, 100),
    description,
    privacy_level: 2,
    scheduled_start_time: startIso,
    scheduled_end_time: endIso,
  };

  if (voiceChannelId) {
    basePayload.entity_type = 2;
    basePayload.channel_id = voiceChannelId;
  } else {
    basePayload.entity_type = 3;
    basePayload.entity_metadata = {
      location: (event.location.trim() || eventUrl).slice(0, 100),
    };
  }

  const path = scheduledEventId
    ? `/guilds/${encodeURIComponent(guildId)}/scheduled-events/${encodeURIComponent(scheduledEventId)}`
    : `/guilds/${encodeURIComponent(guildId)}/scheduled-events`;

  const res = await discordBotRequest<{ id: string }>(path, {
    method: scheduledEventId ? 'PATCH' : 'POST',
    body: JSON.stringify(basePayload),
  });

  return {
    id: res.id,
    url: `https://discord.com/events/${guildId}/${res.id}`,
  };
}

/**
 * Push SyncSlot edits for an already-confirmed event to its linked Discord Scheduled Event,
 * preserving the existing Discord entity_type (Voice/Stage vs External).
 */
export async function syncScheduledEventMetadata(params: {
  guildId: string;
  scheduledEventId: string;
  event: EventDTO;
  confirmed: ConfirmedWindow;
  appBaseUrl: string;
}): Promise<void> {
  const { guildId, scheduledEventId, event, confirmed, appBaseUrl } = params;
  const existing = await getGuildScheduledEvent(guildId, scheduledEventId);
  const eventUrl = buildEventUrl(appBaseUrl, event.id);
  const { startIso, endIso } = resolveConfirmedTimestamps(confirmed);

  const descriptionParts = [event.description.trim(), `SyncSlot: ${eventUrl}`].filter(Boolean);
  const description = descriptionParts.join('\n\n').slice(0, 1000);

  const payload: Record<string, unknown> = {
    name: event.title.slice(0, 100),
    description,
    scheduled_start_time: startIso,
    scheduled_end_time: endIso,
  };

  if (existing.entityType === 3) {
    payload.entity_metadata = {
      location: (event.location.trim() || eventUrl).slice(0, 100),
    };
  }

  await discordBotRequest<unknown>(
    `/guilds/${encodeURIComponent(guildId)}/scheduled-events/${encodeURIComponent(scheduledEventId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

/** Post a confirmed event summary embed using Discord <t:UNIX:F> timestamps. */
export async function postConfirmedAnnouncement(params: {
  channelId: string;
  event: EventDTO;
  confirmed: ConfirmedWindow;
  scheduledEventUrl?: string | null;
  appBaseUrl: string;
}): Promise<{ id: string; channelId: string }> {
  const { channelId, event, confirmed, scheduledEventUrl, appBaseUrl } = params;
  const eventUrl = buildEventUrl(appBaseUrl, event.id);
  const { startUnix, endUnix } = resolveConfirmedTimestamps(confirmed);

  const whenValue =
    confirmed.startMin !== null && confirmed.endMin !== null
      ? `<t:${startUnix}:F> – <t:${endUnix}:t>`
      : `<t:${startUnix}:F>`;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Confirmed Time', value: whenValue, inline: false },
    {
      name: 'Availability',
      value: `${confirmed.freeCount}/${confirmed.respondedCount} available`,
      inline: true,
    },
  ];

  if (event.location) {
    fields.push({ name: 'Location', value: event.location.slice(0, 1024), inline: true });
  }

  const buttons: Array<{ type: number; style: number; label: string; url: string }> = [
    {
      type: 2,
      style: 5,
      label: 'View in SyncSlot',
      url: eventUrl,
    },
  ];

  if (scheduledEventUrl) {
    buttons.push({
      type: 2,
      style: 5,
      label: 'Open Discord Event',
      url: scheduledEventUrl,
    });
  }

  const embed: Record<string, unknown> = {
    title: `Confirmed: ${event.title}`.slice(0, 256),
    url: scheduledEventUrl || eventUrl,
    color: SYNCSLOT_EMBED_COLOR,
    fields,
    footer: { text: `Hosted by ${event.hostName} · SyncSlot` },
  };

  if (event.description) {
    embed.description = event.description.slice(0, 4096);
  }

  const res = await discordBotRequest<{ id: string; channel_id?: string }>(
    `/channels/${encodeURIComponent(channelId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        embeds: [embed],
        components: [{ type: 1, components: buttons }],
      }),
    }
  );

  return {
    id: res.id,
    channelId: res.channel_id || channelId,
  };
}

/** Best-effort deletion of a native Discord Guild Scheduled Event. */
export async function deleteScheduledEvent(
  guildId: string,
  scheduledEventId: string
): Promise<void> {
  await discordBotRequest<unknown>(
    `/guilds/${encodeURIComponent(guildId)}/scheduled-events/${encodeURIComponent(scheduledEventId)}`,
    { method: 'DELETE' }
  );
}

/** Build a Discord CDN avatar URL for a user returned by the Discord REST API. */
export function buildDiscordAvatarUrl(user: {
  id: string;
  avatar?: string | null;
  discriminator?: string;
}): string {
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`;
  }
  if (user.discriminator && user.discriminator !== '0') {
    const idx = Number(user.discriminator) % 5;
    return `https://cdn.discordapp.com/embed/avatars/${Number.isFinite(idx) ? idx : 0}.png`;
  }
  try {
    const idx = Number((BigInt(user.id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
  } catch {
    return 'https://cdn.discordapp.com/embed/avatars/0.png';
  }
}

/** Parse a `https://discord.com/events/{guildId}/{scheduledEventId}` URL. */
export function parseDiscordEventUrl(
  input: string
): { guildId: string; scheduledEventId: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (
      host !== 'discord.com' &&
      host !== 'www.discord.com' &&
      host !== 'ptb.discord.com' &&
      host !== 'canary.discord.com' &&
      host !== 'discordapp.com' &&
      host !== 'www.discordapp.com'
    ) {
      return null;
    }
    const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    if (parts.length !== 3 || parts[0] !== 'events') return null;
    const [, guildId, scheduledEventId] = parts;
    if (!/^\d{5,30}$/.test(guildId) || !/^\d{5,30}$/.test(scheduledEventId)) {
      return null;
    }
    return { guildId, scheduledEventId };
  } catch {
    return null;
  }
}

interface RawDiscordScheduledEvent {
  id?: string;
  guild_id?: string;
  name?: string;
  description?: string | null;
  scheduled_start_time?: string;
  scheduled_end_time?: string | null;
  status?: number;
  entity_type?: number;
  user_count?: number | null;
}

function mapScheduledEvent(
  guildId: string,
  raw: RawDiscordScheduledEvent
): DiscordScheduledEventSummary {
  const id = String(raw.id || '');
  const gId = String(raw.guild_id || guildId);
  return {
    id,
    guildId: gId,
    name: typeof raw.name === 'string' ? raw.name : 'Discord Event',
    description: typeof raw.description === 'string' ? raw.description : '',
    scheduledStartTime: typeof raw.scheduled_start_time === 'string' ? raw.scheduled_start_time : '',
    scheduledEndTime:
      typeof raw.scheduled_end_time === 'string' ? raw.scheduled_end_time : null,
    status: typeof raw.status === 'number' ? raw.status : 1,
    entityType: typeof raw.entity_type === 'number' ? raw.entity_type : 3,
    userCount: typeof raw.user_count === 'number' ? raw.user_count : null,
    url: `https://discord.com/events/${gId}/${id}`,
  };
}

/** List scheduled (status 1) or active (status 2) Guild Scheduled Events sorted by start time. */
export async function listGuildScheduledEvents(
  guildId: string
): Promise<DiscordScheduledEventSummary[]> {
  const raw = await discordBotRequest<RawDiscordScheduledEvent[]>(
    `/guilds/${encodeURIComponent(guildId)}/scheduled-events?with_user_count=true`
  );
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e) => e && typeof e.id === 'string' && (e.status === 1 || e.status === 2))
    .map((e) => mapScheduledEvent(guildId, e))
    .sort((a, b) => a.scheduledStartTime.localeCompare(b.scheduledStartTime));
}

/** Fetch a single Guild Scheduled Event by ID. */
export async function getGuildScheduledEvent(
  guildId: string,
  scheduledEventId: string
): Promise<DiscordScheduledEventSummary> {
  const raw = await discordBotRequest<RawDiscordScheduledEvent>(
    `/guilds/${encodeURIComponent(guildId)}/scheduled-events/${encodeURIComponent(
      scheduledEventId
    )}?with_user_count=true`
  );
  return mapScheduledEvent(guildId, raw);
}

interface RawScheduledEventUserEntry {
  user?: {
    id?: string;
    username?: string;
    global_name?: string | null;
    avatar?: string | null;
    discriminator?: string;
    bot?: boolean;
  };
  member?: {
    nick?: string | null;
  } | null;
}

/** Fetch non-bot users who clicked "Interested" on a Discord Guild Scheduled Event (paginated). */
export async function listScheduledEventUsers(
  guildId: string,
  scheduledEventId: string,
  maxPages = 5
): Promise<DiscordInterestedUser[]> {
  const seen = new Set<string>();
  const users: DiscordInterestedUser[] = [];
  let after: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    const query: string = after
      ? `limit=100&with_member=true&after=${encodeURIComponent(after)}`
      : 'limit=100&with_member=true';
    const raw: RawScheduledEventUserEntry[] = await discordBotRequest<RawScheduledEventUserEntry[]>(
      `/guilds/${encodeURIComponent(guildId)}/scheduled-events/${encodeURIComponent(
        scheduledEventId
      )}/users?${query}`
    );

    if (!Array.isArray(raw) || raw.length === 0) break;

    let lastId: string | null = null;
    for (const item of raw) {
      const u = item?.user;
      if (!u || typeof u.id !== 'string' || u.id.length === 0) continue;
      lastId = u.id;
      if (u.bot) continue;
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      users.push({
        id: u.id,
        username: typeof u.username === 'string' && u.username ? u.username : `discord_${u.id}`,
        globalName: typeof u.global_name === 'string' ? u.global_name : null,
        nick: typeof item?.member?.nick === 'string' ? item.member.nick : null,
        avatarUrl: buildDiscordAvatarUrl({
          id: u.id,
          avatar: u.avatar,
          discriminator: u.discriminator,
        }),
      });
    }

    if (raw.length < 100 || !lastId) break;
    after = lastId;
  }

  return users;
}
