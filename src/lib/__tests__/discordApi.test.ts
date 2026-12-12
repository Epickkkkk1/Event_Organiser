import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as devLoginPost } from '@/app/api/auth/dev-login/route';
import { GET as calendarGet } from '@/app/api/calendar/route';
import { GET as discordGuildsGet } from '@/app/api/discord/guilds/route';
import { GET as guildScheduledEventsGet } from '@/app/api/discord/guilds/[guildId]/scheduled-events/route';
import { POST as confirmPost } from '@/app/api/events/[id]/confirm/route';
import { POST as announcePost } from '@/app/api/events/[id]/discord/announce/route';
import { POST as linkPost } from '@/app/api/events/[id]/discord/link/route';
import { POST as publishPost } from '@/app/api/events/[id]/discord/publish/route';
import { POST as syncPost } from '@/app/api/events/[id]/discord/sync/route';
import { POST as participantsPost } from '@/app/api/events/[id]/participants/route';
import { PATCH as participantPatch } from '@/app/api/events/[id]/participants/[pid]/route';
import { PATCH as eventPatch, GET as eventGet } from '@/app/api/events/[id]/route';
import { POST as eventsPost } from '@/app/api/events/route';
import { generateMetadata } from '@/app/e/[id]/page';
import { SESSION_COOKIE_NAME } from '@/lib/server/auth';
import {
  DISCORD_API_BASE,
  DiscordApiError,
  SYNCSLOT_EMBED_COLOR,
  createOrUpdateScheduledEvent,
  getGuildScheduledEvent,
  isDiscordBotConfigured,
  listBotGuilds,
  listGuildChannels,
  listGuildScheduledEvents,
  listScheduledEventUsers,
  parseDiscordEventUrl,
  postConfirmedAnnouncement,
  postOrUpdatePollAnnouncement,
  syncScheduledEventMetadata,
} from '@/lib/server/discordApi';
import { resetDiscordSyncCacheForTests } from '@/lib/server/eventService';
import type { ConfirmedWindow, EventDTO } from '@/lib/types';

function makeEvent(overrides: Partial<EventDTO> = {}): EventDTO {
  return {
    id: 'ev-test-1',
    hostParticipantId: 'p-host',
    hostName: 'Alex',
    hostUserId: 'dev-host',
    discordGuildId: 'guild-1',
    discordGuildName: 'Squad Server',
    restrictToGuild: false,
    discordChannelId: 'ch-text-1',
    discordAnnouncementMessageId: null,
    discordScheduledEventId: null,
    discordEventUrl: null,
    title: 'Weekend Tabletop Night',
    mode: 'timeSlot',
    status: 'polling',
    searchStart: '2026-08-01',
    searchEnd: '2026-08-07',
    dayStartMin: 1080,
    dayEndMin: 1320,
    durationMode: 'fixed',
    durationValue: 4,
    location: 'Discord VC / Tabletopia',
    description: 'Bring your character sheets!',
    deadline: '2026-07-30T20:00',
    viewModeOverride: null,
    confirmed: null,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function extractCookiePair(res: Response, cookieName: string): string | null {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const header of setCookies) {
    const firstPart = header.split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx !== -1 && firstPart.slice(0, eqIdx).trim() === cookieName) {
      return firstPart;
    }
  }
  return null;
}

function jsonRequest(url: string, method: string, body?: unknown, cookie?: string): Request {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['cookie'] = cookie;
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Discord REST API v10 Client', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    resetDiscordSyncCacheForTests();
    vi.restoreAllMocks();
    process.env = { ...origEnv };
  });

  it('checks bot configuration and propagates missing-token errors', async () => {
    delete process.env.DISCORD_BOT_TOKEN;
    expect(isDiscordBotConfigured()).toBe(false);

    await expect(listBotGuilds()).rejects.toMatchObject({
      name: 'DiscordApiError',
      status: 503,
      code: 'DISCORD_BOT_NOT_CONFIGURED',
    });

    process.env.DISCORD_BOT_TOKEN = 'bot-secret-token';
    expect(isDiscordBotConfigured()).toBe(true);
  });

  it('filters and sorts text (0) and voice (2) channels in listGuildChannels', async () => {
    process.env.DISCORD_BOT_TOKEN = 'bot-secret-token';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify([
          { id: 'cat-1', name: 'General', type: 4, position: 0 },
          { id: 'txt-2', name: 'announcements', type: 0, position: 2 },
          { id: 'txt-1', name: 'general', type: 0, position: 1 },
          { id: 'vc-2', name: 'Raid Room', type: 2, position: 4 },
          { id: 'vc-1', name: 'Lobby', type: 2, position: 3 },
          { id: 'stage-1', name: 'Stage', type: 13, position: 5 },
        ]),
        { status: 200 }
      )
    );

    const channels = await listGuildChannels('guild-123');
    expect(fetchMock).toHaveBeenCalledWith(
      `${DISCORD_API_BASE}/guilds/guild-123/channels`,
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bot bot-secret-token' }),
      })
    );
    expect(channels.textChannels).toEqual([
      { id: 'txt-1', name: 'general' },
      { id: 'txt-2', name: 'announcements' },
    ]);
    expect(channels.voiceChannels).toEqual([
      { id: 'vc-1', name: 'Lobby' },
      { id: 'vc-2', name: 'Raid Room' },
    ]);
  });

  it('posts and patches poll announcement embeds with teal color and Link button', async () => {
    process.env.DISCORD_BOT_TOKEN = 'bot-secret-token';
    const calls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, method, body });
      return new Response(JSON.stringify({ id: 'msg-999', channel_id: 'ch-text-1' }), { status: 200 });
    });

    const event = makeEvent();
    const postResult = await postOrUpdatePollAnnouncement({
      channelId: 'ch-text-1',
      event,
      appBaseUrl: 'https://syncslot.example.com/',
      respondedCount: 2,
      totalCount: 5,
    });

    expect(postResult).toEqual({ id: 'msg-999', channelId: 'ch-text-1' });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe(`${DISCORD_API_BASE}/channels/ch-text-1/messages`);

    const embed = (calls[0].body.embeds as Array<Record<string, unknown>>)[0];
    expect(embed.color).toBe(SYNCSLOT_EMBED_COLOR);
    expect(embed.title).toBe('Weekend Tabletop Night');
    expect(JSON.stringify(embed.fields)).toContain('2/5 responded');

    const row = (calls[0].body.components as Array<Record<string, unknown>>)[0];
    expect(row.type).toBe(1);
    const btn = (row.components as Array<Record<string, unknown>>)[0];
    expect(btn).toMatchObject({
      type: 2,
      style: 5,
      url: 'https://syncslot.example.com/e/ev-test-1',
    });

    // Editing an existing announcement message uses PATCH
    const patchResult = await postOrUpdatePollAnnouncement({
      channelId: 'ch-text-1',
      messageId: 'msg-999',
      event,
      appBaseUrl: 'https://syncslot.example.com',
      respondedCount: 4,
      totalCount: 5,
    });

    expect(patchResult).toEqual({ id: 'msg-999', channelId: 'ch-text-1' });
    expect(calls[1].method).toBe('PATCH');
    expect(calls[1].url).toBe(`${DISCORD_API_BASE}/channels/ch-text-1/messages/msg-999`);
  });

  it('creates External and Voice scheduled events and patches existing ones', async () => {
    process.env.DISCORD_BOT_TOKEN = 'bot-secret-token';
    const calls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, method, body });
      return new Response(JSON.stringify({ id: 'se-777' }), { status: 200 });
    });

    // 1. dateOnly External event (end > start must hold even when dateStart === dateEnd)
    const dateOnlyConfirmed: ConfirmedWindow = {
      dateStart: '2026-09-10',
      dateEnd: '2026-09-10',
      startMin: null,
      endMin: null,
      keys: ['2026-09-10'],
      freeCount: 3,
      respondedCount: 3,
      busyNames: [],
    };
    const extEvent = makeEvent({ mode: 'dateOnly', location: 'Kyoto Station' });

    const extRes = await createOrUpdateScheduledEvent({
      guildId: 'guild-1',
      event: extEvent,
      confirmed: dateOnlyConfirmed,
      voiceChannelId: null,
      appBaseUrl: 'https://syncslot.example.com',
    });

    expect(extRes).toEqual({
      id: 'se-777',
      url: 'https://discord.com/events/guild-1/se-777',
    });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe(`${DISCORD_API_BASE}/guilds/guild-1/scheduled-events`);
    expect(calls[0].body).toMatchObject({
      name: 'Weekend Tabletop Night',
      privacy_level: 2,
      entity_type: 3,
      entity_metadata: { location: 'Kyoto Station' },
    });
    const extStart = Date.parse(String(calls[0].body.scheduled_start_time));
    const extEnd = Date.parse(String(calls[0].body.scheduled_end_time));
    expect(extEnd).toBeGreaterThan(extStart);

    // 2. timeSlot Voice event with existing scheduledEventId (PATCH)
    const timeSlotConfirmed: ConfirmedWindow = {
      dateStart: '2026-08-03',
      dateEnd: '2026-08-03',
      startMin: 1140, // 19:00 HKT = 11:00 UTC
      endMin: 1260, // 21:00 HKT = 13:00 UTC
      keys: ['2026-08-03|1140', '2026-08-03|1170', '2026-08-03|1200', '2026-08-03|1230'],
      freeCount: 4,
      respondedCount: 4,
      busyNames: [],
    };
    const voiceRes = await createOrUpdateScheduledEvent({
      guildId: 'guild-1',
      scheduledEventId: 'se-777',
      event: makeEvent(),
      confirmed: timeSlotConfirmed,
      voiceChannelId: 'vc-1',
      appBaseUrl: 'https://syncslot.example.com',
    });

    expect(voiceRes.url).toBe('https://discord.com/events/guild-1/se-777');
    expect(calls[1].method).toBe('PATCH');
    expect(calls[1].url).toBe(`${DISCORD_API_BASE}/guilds/guild-1/scheduled-events/se-777`);
    expect(calls[1].body).toMatchObject({
      privacy_level: 2,
      entity_type: 2,
      channel_id: 'vc-1',
      scheduled_start_time: '2026-08-03T11:00:00.000Z',
      scheduled_end_time: '2026-08-03T13:00:00.000Z',
    });
    expect(calls[1].body.entity_metadata).toBeUndefined();
  });

  it('syncScheduledEventMetadata preserves Voice entity_type and updates External location', async () => {
    process.env.DISCORD_BOT_TOKEN = 'bot-tok';
    const confirmed: ConfirmedWindow = {
      dateStart: '2026-08-05',
      dateEnd: '2026-08-05',
      startMin: 1140,
      endMin: 1260,
      keys: ['2026-08-05|1140'],
      freeCount: 3,
      respondedCount: 3,
      busyNames: [],
    };
    const ev = makeEvent({
      title: 'Updated Voice Title',
      location: 'Main Lobby',
      description: 'Updated notes',
    });

    let currentEntityType = 2;
    const patchBodies: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (!init?.method || init.method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'se-meta-1',
            guild_id: 'guild-1',
            name: 'Old',
            scheduled_start_time: '2026-08-05T11:00:00.000Z',
            status: 1,
            entity_type: currentEntityType,
          }),
          { status: 200 }
        );
      }
      patchBodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: 'se-meta-1' }), { status: 200 });
    });

    await syncScheduledEventMetadata({
      guildId: 'guild-1',
      scheduledEventId: 'se-meta-1',
      event: ev,
      confirmed,
      appBaseUrl: 'https://syncslot.test',
    });
    expect(patchBodies[0].name).toBe('Updated Voice Title');
    expect(patchBodies[0].entity_metadata).toBeUndefined();

    currentEntityType = 3;
    await syncScheduledEventMetadata({
      guildId: 'guild-1',
      scheduledEventId: 'se-meta-1',
      event: ev,
      confirmed,
      appBaseUrl: 'https://syncslot.test',
    });
    expect(patchBodies[1].entity_metadata).toEqual({ location: 'Main Lobby' });
  });

  it('posts confirmed announcement with <t:UNIX:F> timestamp and Link buttons', async () => {
    process.env.DISCORD_BOT_TOKEN = 'bot-secret-token';
    let capturedBody: Record<string, unknown> = {};

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: 'msg-conf-1', channel_id: 'ch-text-1' }), { status: 200 });
    });

    const confirmed: ConfirmedWindow = {
      dateStart: '2026-08-03',
      dateEnd: '2026-08-03',
      startMin: 1140,
      endMin: 1260,
      keys: ['2026-08-03|1140'],
      freeCount: 3,
      respondedCount: 4,
      busyNames: ['Bob'],
    };

    const res = await postConfirmedAnnouncement({
      channelId: 'ch-text-1',
      event: makeEvent(),
      confirmed,
      scheduledEventUrl: 'https://discord.com/events/guild-1/se-777',
      appBaseUrl: 'https://syncslot.example.com',
    });

    expect(res).toEqual({ id: 'msg-conf-1', channelId: 'ch-text-1' });
    const embed = (capturedBody.embeds as Array<Record<string, unknown>>)[0];
    const startUnix = Math.floor(Date.parse('2026-08-03T11:00:00.000Z') / 1000);
    expect(JSON.stringify(embed.fields)).toContain(`<t:${startUnix}:F>`);

    const row = (capturedBody.components as Array<Record<string, unknown>>)[0];
    const buttons = row.components as Array<Record<string, unknown>>;
    expect(buttons).toHaveLength(2);
    expect(buttons[0].url).toBe('https://syncslot.example.com/e/ev-test-1');
    expect(buttons[1].url).toBe('https://discord.com/events/guild-1/se-777');
  });

  it('propagates Discord API errors with status and message', async () => {
    process.env.DISCORD_BOT_TOKEN = 'bot-secret-token';
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ message: 'Missing Permissions', code: 50013 }), { status: 403 })
    );

    await expect(
      postOrUpdatePollAnnouncement({
        channelId: 'ch-locked',
        event: makeEvent(),
        appBaseUrl: 'https://syncslot.example.com',
        respondedCount: 0,
        totalCount: 1,
      })
    ).rejects.toThrowError(DiscordApiError);

    try {
      await listBotGuilds();
    } catch (err) {
      expect(err).toBeInstanceOf(DiscordApiError);
      expect((err as DiscordApiError).status).toBe(403);
      expect((err as DiscordApiError).code).toBe(50013);
      expect((err as DiscordApiError).message).toContain('Missing Permissions');
    }
  });
  it('parses Discord event URLs, lists active/scheduled guild events, and paginates non-bot interested users', async () => {
    expect(
      parseDiscordEventUrl('https://discord.com/events/123456789012345678/987654321098765432')
    ).toEqual({
      guildId: '123456789012345678',
      scheduledEventId: '987654321098765432',
    });
    expect(
      parseDiscordEventUrl('https://ptb.discord.com/events/123456789012345678/987654321098765432/?ref=share')
    ).toEqual({
      guildId: '123456789012345678',
      scheduledEventId: '987654321098765432',
    });
    expect(parseDiscordEventUrl('https://example.com/events/123456/789012')).toBeNull();
    expect(parseDiscordEventUrl('https://discord.com/channels/123456/789012')).toBeNull();

    process.env.DISCORD_BOT_TOKEN = 'bot-secret-token';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/guilds/g-1/scheduled-events?with_user_count=true')) {
        return new Response(
          JSON.stringify([
            {
              id: 'se-done',
              guild_id: 'g-1',
              name: 'Old Event',
              scheduled_start_time: '2026-08-01T10:00:00.000Z',
              status: 3, // COMPLETED
              entity_type: 2,
              user_count: 5,
            },
            {
              id: 'se-later',
              guild_id: 'g-1',
              name: 'Later Raid',
              scheduled_start_time: '2026-08-05T18:00:00.000Z',
              status: 1,
              entity_type: 3,
              user_count: 4,
            },
            {
              id: 'se-soon',
              guild_id: 'g-1',
              name: 'Active Hangout',
              scheduled_start_time: '2026-08-02T12:00:00.000Z',
              status: 2,
              entity_type: 2,
              user_count: 2,
            },
          ]),
          { status: 200 }
        );
      }

      if (url.endsWith('/guilds/g-1/scheduled-events/se-soon?with_user_count=true')) {
        return new Response(
          JSON.stringify({
            id: 'se-soon',
            guild_id: 'g-1',
            name: 'Active Hangout',
            scheduled_start_time: '2026-08-02T12:00:00.000Z',
            status: 2,
            entity_type: 2,
            user_count: 2,
          }),
          { status: 200 }
        );
      }

      if (url.includes('/guilds/g-1/scheduled-events/se-soon/users?')) {
        if (!url.includes('after=')) {
          const page1 = Array.from({ length: 100 }, (_, i) => ({
            user: {
              id: `${1000 + i}`,
              username: `u${i}`,
              global_name: `User ${i}`,
              avatar: null,
              discriminator: '0',
              bot: i === 0, // filter bot out
            },
            member: { nick: i === 1 ? 'NickOne' : null },
          }));
          return new Response(JSON.stringify(page1), { status: 200 });
        }
        return new Response(
          JSON.stringify([
            {
              user: {
                id: '2001',
                username: 'bob',
                global_name: 'Bob',
                avatar: 'abc123',
                bot: false,
              },
              member: { nick: 'Bobby' },
            },
          ]),
          { status: 200 }
        );
      }

      return new Response('Not found', { status: 404 });
    });

    const events = await listGuildScheduledEvents('g-1');
    expect(events.map((e) => e.id)).toEqual(['se-soon', 'se-later']);
    expect(events[0].url).toBe('https://discord.com/events/g-1/se-soon');

    const single = await getGuildScheduledEvent('g-1', 'se-soon');
    expect(single.name).toBe('Active Hangout');

    const interested = await listScheduledEventUsers('g-1', 'se-soon');
    // 99 non-bots from page 1 + 1 from page 2 = 100
    expect(interested).toHaveLength(100);
    expect(interested[0]).toMatchObject({
      id: '1001',
      nick: 'NickOne',
    });
    expect(interested[99]).toMatchObject({
      id: '2001',
      nick: 'Bobby',
      avatarUrl: 'https://cdn.discordapp.com/avatars/2001/abc123.png',
    });
  });
});

describe('Discord API Routes & Open Graph Metadata', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncslot-discord-routes-'));
  const tempDb = path.join(tempDir, 'discord-routes.db');
  const origEnv = { ...process.env };

  beforeAll(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.EVENTS_DB_PATH = tempDb;
    process.env.SESSION_SECRET = 'vitest-discord-routes-secret';
    delete process.env.DISCORD_CLIENT_ID;
    delete process.env.DISCORD_CLIENT_SECRET;
    process.env.ENABLE_DEV_AUTH = 'true';
  });

  afterEach(() => {
    resetDiscordSyncCacheForTests();
    vi.restoreAllMocks();
    process.env = {
      ...origEnv,
      EVENTS_DB_PATH: tempDb,
      SESSION_SECRET: 'vitest-discord-routes-secret',
      ENABLE_DEV_AUTH: 'true',
    };
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.DISCORD_CLIENT_ID;
    delete process.env.DISCORD_CLIENT_SECRET;
    delete process.env.DISCORD_BOT_TOKEN;
  });

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup
    }
  });

  it('handles GET /api/discord/guilds, POST announce/publish routes, and safe OG metadata', async () => {
    // 1. Unauthenticated /api/discord/guilds -> 401
    const unauthGuilds = await discordGuildsGet(new Request('http://localhost:3000/api/discord/guilds'));
    expect(unauthGuilds.status).toBe(401);

    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const memberLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    const memberCookie = extractCookiePair(memberLogin, SESSION_COOKIE_NAME)!;

    // 2. Without DISCORD_BOT_TOKEN -> 200 { botConfigured: false, guilds: [] }
    const noBotRes = await discordGuildsGet(
      new Request('http://localhost:3000/api/discord/guilds', { headers: { cookie: hostCookie } })
    );
    expect(noBotRes.status).toBe(200);
    expect(await noBotRes.json()).toEqual({ botConfigured: false, guilds: [] });

    // 3. With DISCORD_BOT_TOKEN -> intersects session guilds with bot guilds & fetches channels
    process.env.DISCORD_BOT_TOKEN = 'bot-tok';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === `${DISCORD_API_BASE}/users/@me/guilds`) {
        return new Response(
          JSON.stringify([
            { id: 'dev-guild-1', name: 'SyncSlot Dev Server', icon: null },
            { id: 'other-bot-guild', name: 'Other', icon: null },
          ]),
          { status: 200 }
        );
      }
      if (url === `${DISCORD_API_BASE}/guilds/dev-guild-1/channels`) {
        return new Response(
          JSON.stringify([
            { id: 'ch-1', name: 'events', type: 0, position: 0 },
            { id: 'vc-1', name: 'Voice', type: 2, position: 1 },
          ]),
          { status: 200 }
        );
      }
      if (url === `${DISCORD_API_BASE}/channels/ch-1/messages` && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'msg-101', channel_id: 'ch-1' }), { status: 200 });
      }
      if (url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events` && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'se-202' }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const guildsRes = await discordGuildsGet(
      new Request('http://localhost:3000/api/discord/guilds', { headers: { cookie: hostCookie } })
    );
    expect(guildsRes.status).toBe(200);
    const guildsJson = await guildsRes.json();
    expect(guildsJson.botConfigured).toBe(true);
    expect(guildsJson.guilds).toEqual([
      {
        id: 'dev-guild-1',
        name: 'SyncSlot Dev Server',
        icon: null,
        textChannels: [{ id: 'ch-1', name: 'events' }],
        voiceChannels: [{ id: 'vc-1', name: 'Voice' }],
      },
    ]);

    // 4. Create an unrestricted guild-linked event with a private recurring rule on member1
    const createRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Design Review',
          mode: 'timeSlot',
          searchStart: '2026-08-10',
          searchEnd: '2026-08-12',
          dayStartMin: 600,
          dayEndMin: 960,
          durationMode: 'fixed',
          durationValue: 2,
          discordGuildId: 'dev-guild-1',
          discordChannelId: 'ch-1',
          restrictToGuild: false,
        },
        hostCookie
      )
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const eventId = created.eventId as string;
    expect(created.event.discordChannelId).toBe('ch-1');

    const joinRes = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/participants`, 'POST', {}, memberCookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    const joined = await joinRes.json();

    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/participants/${joined.participantId}`,
        'PATCH',
        {
          status: 'responded',
          recurringRules: [
            {
              id: 'r-secret',
              label: 'SUPER_SECRET_THERAPY_SESSION',
              days: [0],
              startMin: 600,
              endMin: 660,
              isPublicLabel: false,
              enabled: true,
              exceptions: [],
            },
          ],
        },
        memberCookie
      ),
      { params: Promise.resolve({ id: eventId, pid: joined.participantId }) }
    );

    // Polling OG metadata includes title, window, Polling, 1/2 responded, and NO private rule label
    const pollingOg = await generateMetadata({ params: Promise.resolve({ id: eventId }) });
    expect(pollingOg.openGraph?.title).toContain('Design Review');
    expect(pollingOg.openGraph?.title).toContain('Polling');
    expect(pollingOg.openGraph?.description).toContain('1/2 responded');
    expect(pollingOg.openGraph?.description).not.toContain('SUPER_SECRET_THERAPY_SESSION');

    // 5. Non-host member cannot announce (403)
    const memberAnnounce = await announcePost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/discord/announce`, 'POST', {}, memberCookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(memberAnnounce.status).toBe(403);

    // Host announces -> persists messageId & channelId
    const hostAnnounce = await announcePost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/discord/announce`, 'POST', {}, hostCookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(hostAnnounce.status).toBe(200);
    const announceJson = await hostAnnounce.json();
    expect(announceJson.channelId).toBe('ch-1');
    expect(announceJson.messageId).toBe('msg-101');
    expect(announceJson.event.discordAnnouncementMessageId).toBe('msg-101');

    // 6. Publish before confirm -> 400 EVENT_NOT_CONFIRMED
    const preConfirmPublish = await publishPost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/discord/publish`, 'POST', {}, hostCookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(preConfirmPublish.status).toBe(400);

    // Confirm event
    await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/confirm`,
        'POST',
        { keys: ['2026-08-11|720', '2026-08-11|750'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventId }) }
    );

    // Confirmed OG metadata shows Confirmed + date/time
    const confirmedOg = await generateMetadata({ params: Promise.resolve({ id: eventId }) });
    expect(confirmedOg.openGraph?.title).toContain('Confirmed');
    expect(confirmedOg.openGraph?.description).toContain('12:00–13:00');
    expect(confirmedOg.openGraph?.description).toContain('1/2 responded');
    expect(confirmedOg.openGraph?.description).not.toContain('SUPER_SECRET_THERAPY_SESSION');

    // Host publishes scheduled event + confirmed announcement
    const publishRes = await publishPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/discord/publish`,
        'POST',
        { voiceChannelId: 'vc-1', postAnnouncement: true },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(publishRes.status).toBe(200);
    const publishJson = await publishRes.json();
    expect(publishJson.scheduledEventId).toBe('se-202');
    expect(publishJson.scheduledEventUrl).toBe('https://discord.com/events/dev-guild-1/se-202');
    expect(publishJson.announcementMessageId).toBe('msg-101');
    expect(publishJson.event.discordScheduledEventId).toBe('se-202');
    expect(publishJson.event.discordEventUrl).toBe('https://discord.com/events/dev-guild-1/se-202');
  });

  it('links existing Discord events, syncs Interested users into SyncSlot & busy-blocking, and releases when un-interested', async () => {
    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const m1Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    const m1Cookie = extractCookiePair(m1Login, SESSION_COOKIE_NAME)!;

    process.env.DISCORD_BOT_TOKEN = 'bot-tok';

    let discordInterested: Array<{
      user: {
        id: string;
        username: string;
        global_name: string | null;
        avatar: string | null;
        discriminator?: string;
        bot?: boolean;
      };
      member?: { nick: string | null };
    }> = [
      {
        user: {
          id: '999000111222333444',
          username: 'bob_discord',
          global_name: 'Bob',
          avatar: null,
          discriminator: '0',
        },
        member: { nick: 'Bobby' },
      },
    ];

    let usersFetchCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events?with_user_count=true`) {
        return new Response(
          JSON.stringify([
            {
              id: 'se-existing-555',
              guild_id: 'dev-guild-1',
              name: 'Existing Discord Event',
              scheduled_start_time: '2026-11-15T14:00:00.000Z',
              scheduled_end_time: '2026-11-15T16:00:00.000Z',
              status: 1,
              entity_type: 2,
              user_count: discordInterested.length,
            },
          ]),
          { status: 200 }
        );
      }
      if (url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events/se-existing-555?with_user_count=true`) {
        return new Response(
          JSON.stringify({
            id: 'se-existing-555',
            guild_id: 'dev-guild-1',
            name: 'Existing Discord Event',
            scheduled_start_time: '2026-11-15T14:00:00.000Z',
            status: 1,
            entity_type: 2,
            user_count: discordInterested.length,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/guilds/dev-guild-1/scheduled-events/se-existing-555/users?')) {
        usersFetchCount += 1;
        return new Response(JSON.stringify(discordInterested), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    // 1. Host lists scheduled events for dev-guild-1
    const listEventsRes = await guildScheduledEventsGet(
      new Request('http://localhost:3000/api/discord/guilds/dev-guild-1/scheduled-events', {
        headers: { cookie: hostCookie },
      }),
      { params: Promise.resolve({ guildId: 'dev-guild-1' }) }
    );
    expect(listEventsRes.status).toBe(200);
    const listEventsJson = await listEventsRes.json();
    expect(listEventsJson.events).toHaveLength(1);
    expect(listEventsJson.events[0].id).toBe('se-existing-555');

    // 2. Host creates Event A (Nov 15 13:00-18:00), confirms 14:00-16:00, and creates Event B (same day)
    const createARes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Board Games Night',
          mode: 'timeSlot',
          searchStart: '2026-11-15',
          searchEnd: '2026-11-15',
          dayStartMin: 780,
          dayEndMin: 1080,
          durationMode: 'fixed',
          durationValue: 4,
          discordGuildId: 'dev-guild-1',
        },
        hostCookie
      )
    );
    const eventAId = (await createARes.json()).eventId as string;

    const joinM1Res = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventAId}/participants`, 'POST', {}, m1Cookie),
      { params: Promise.resolve({ id: eventAId }) }
    );
    const m1InAId = (await joinM1Res.json()).participantId as string;
    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/participants/${m1InAId}`,
        'PATCH',
        { status: 'responded', manualBusy: [] },
        m1Cookie
      ),
      { params: Promise.resolve({ id: eventAId, pid: m1InAId }) }
    );

    await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/confirm`,
        'POST',
        { keys: ['2026-11-15|840', '2026-11-15|870', '2026-11-15|900', '2026-11-15|930'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventAId }) }
    );

    const createBRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Side Quest',
          mode: 'timeSlot',
          searchStart: '2026-11-15',
          searchEnd: '2026-11-15',
          dayStartMin: 780,
          dayEndMin: 1080,
          durationMode: 'fixed',
          durationValue: 2,
          discordGuildId: 'dev-guild-1',
        },
        hostCookie
      )
    );
    const eventBId = (await createBRes.json()).eventId as string;

    // 3. Link Event A to existing Discord event se-existing-555 -> automatically syncs Bob in as responded!
    const linkRes = await linkPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/discord/link`,
        'POST',
        { guildId: 'dev-guild-1', scheduledEventId: 'se-existing-555' },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(linkRes.status).toBe(200);
    const linkJson = await linkRes.json();
    expect(linkJson.scheduledEventId).toBe('se-existing-555');
    expect(linkJson.sync).toMatchObject({
      skipped: false,
      added: 1,
      removed: 0,
      interestedCount: 1,
    });

    const bobInA = linkJson.state.participants.find(
      (p: { discordUserId: string }) => p.discordUserId === '999000111222333444'
    );
    expect(bobInA).toMatchObject({
      name: 'Bobby',
      status: 'responded',
    });
    expect(linkJson.event.confirmed.respondedCount).toBe(2);
    expect(linkJson.event.confirmed.freeCount).toBe(2);
    expect(
      linkJson.state.participants.some(
        (p: { discordUserId: string }) => p.discordUserId === 'dev-member-1'
      )
    ).toBe(true);

    // 4. Bob appears in /api/calendar with confirmedEvent busy block for Board Games Night!
    const calWithBob = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-11', {
          headers: { cookie: hostCookie },
        })
      )
    ).json();
    const bobCal = calWithBob.members.find(
      (m: { id: string }) => m.id === '999000111222333444'
    );
    expect(bobCal).toBeDefined();
    expect(
      bobCal.busyBlocks.some(
        (b: { source?: string; eventId?: string; startMin: number | null; endMin: number | null }) =>
          b.source === 'confirmedEvent' &&
          b.eventId === eventAId &&
          b.startMin === 840 &&
          b.endMin === 960
      )
    ).toBe(true);

    // 5. Auto-sync respects 60s TTL throttle on GET /api/events/[id]
    const callsBeforeTtlGet = usersFetchCount;
    const ttlGetRes = await eventGet(
      new Request(`http://localhost:3000/api/events/${eventAId}`, {
        headers: { cookie: hostCookie },
      }),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(ttlGetRes.status).toBe(200);
    expect(usersFetchCount).toBe(callsBeforeTtlGet);

    resetDiscordSyncCacheForTests();
    await eventGet(
      new Request(`http://localhost:3000/api/events/${eventAId}`, {
        headers: { cookie: hostCookie },
      }),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(usersFetchCount).toBe(callsBeforeTtlGet + 1);

    // 6. Bob un-clicks Interested in Discord -> manual sync removes Bob (and keeps Alice) and frees Bob's busy block!
    discordInterested = [];
    const syncRemoveRes = await syncPost(
      jsonRequest(`http://localhost:3000/api/events/${eventAId}/discord/sync`, 'POST', undefined, hostCookie),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(syncRemoveRes.status).toBe(200);
    const syncRemoveJson = await syncRemoveRes.json();
    expect(syncRemoveJson).toMatchObject({
      skipped: false,
      added: 0,
      removed: 1,
      interestedCount: 0,
    });
    expect(
      syncRemoveJson.state.participants.some(
        (p: { discordUserId: string }) => p.discordUserId === '999000111222333444'
      )
    ).toBe(false);
    expect(
      syncRemoveJson.state.participants.some(
        (p: { discordUserId: string }) => p.discordUserId === 'dev-member-1'
      )
    ).toBe(true);

    const calAfterUninterested = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-11', {
          headers: { cookie: hostCookie },
        })
      )
    ).json();
    const bobCalAfter = calAfterUninterested.members.find(
      (m: { id: string }) => m.id === '999000111222333444'
    );
    expect(
      bobCalAfter?.busyBlocks.some(
        (b: { eventId?: string }) => b.eventId === eventAId
      ) ?? false
    ).toBe(false);

    const bobCookie = await createSessionAndCookieForTestUser(
      '999000111222333444',
      'dev-guild-1'
    );
    const joinBRes = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventBId}/participants`, 'POST', {}, bobCookie),
      { params: Promise.resolve({ id: eventBId }) }
    );
    expect(joinBRes.status).toBe(201);
    const eventBView = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${eventBId}`, {
          headers: { cookie: hostCookie },
        }),
        { params: Promise.resolve({ id: eventBId }) }
      )
    ).json();
    const bobInB = eventBView.participants.find(
      (p: { discordUserId: string }) => p.discordUserId === '999000111222333444'
    );
    expect(bobInB.accountBusyBlocks).toHaveLength(0);

    // 7. Unlink clears discordScheduledEventId & discordEventUrl without touching Event A itself
    const unlinkRes = await linkPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/discord/link`,
        'POST',
        { unlink: true },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(unlinkRes.status).toBe(200);
    const unlinkJson = await unlinkRes.json();
    expect(unlinkJson.unlinked).toBe(true);
    expect(unlinkJson.event.discordScheduledEventId).toBeNull();
    expect(unlinkJson.event.discordEventUrl).toBeNull();
  });

  it('imports personal saved routines (with exclusions) and busy blocks when syncing Discord Interested users', async () => {
    const { PUT: routinesPut } = await import('@/app/api/me/routines/route');
    const { POST: busyBlocksPost } = await import('@/app/api/me/busy-blocks/route');
    const { computeConsensus } = await import('@/lib/consensus');

    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const m1Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    const m1Cookie = extractCookiePair(m1Login, SESSION_COOKIE_NAME)!;

    // Member1 sets a weekday work routine (Mon-Fri 09:00-18:00) with Tue 2026-12-08 excluded (day off)
    // and a specific busy block on Wed 2026-12-09 19:00-21:00
    await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              label: 'Office Work',
              days: [0, 1, 2, 3, 4],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: ['2026-12-08'],
            },
          ],
        },
        m1Cookie
      )
    );
    await busyBlocksPost(
      jsonRequest(
        'http://localhost:3000/api/me/busy-blocks',
        'POST',
        {
          dateStart: '2026-12-09',
          dateEnd: '2026-12-09',
          startMin: 1140,
          endMin: 1260,
          label: 'Dinner',
          isPublicLabel: true,
        },
        m1Cookie
      )
    );

    process.env.DISCORD_BOT_TOKEN = 'bot-tok';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events/se-sync-routines?with_user_count=true`) {
        return new Response(
          JSON.stringify({
            id: 'se-sync-routines',
            guild_id: 'dev-guild-1',
            name: 'Weekday Coffee',
            scheduled_start_time: '2026-12-07T02:00:00.000Z',
            status: 1,
            entity_type: 3,
            user_count: 1,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/guilds/dev-guild-1/scheduled-events/se-sync-routines/users?')) {
        return new Response(
          JSON.stringify([
            {
              user: {
                id: 'dev-member-1',
                username: 'jamie_dev',
                global_name: 'Jamie',
                avatar: null,
              },
            },
          ]),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    // Host creates a polling event covering Mon Dec 7 - Wed Dec 9, 09:00-18:00
    const createRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Daytime Hangout',
          mode: 'timeSlot',
          searchStart: '2026-12-07',
          searchEnd: '2026-12-09',
          dayStartMin: 540,
          dayEndMin: 1080,
          durationMode: 'fixed',
          durationValue: 4, // 2 hours
          discordGuildId: 'dev-guild-1',
        },
        hostCookie
      )
    );
    const { eventId } = await createRes.json();

    // Link & sync Interested users -> Jamie should be added as 'responded' with their routine + exception!
    const linkRes = await linkPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/discord/link`,
        'POST',
        { guildId: 'dev-guild-1', scheduledEventId: 'se-sync-routines' },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(linkRes.status).toBe(200);
    const linkJson = await linkRes.json();
    const jamie = linkJson.state.participants.find(
      (p: { discordUserId: string }) => p.discordUserId === 'dev-member-1'
    );
    expect(jamie).toBeDefined();
    expect(jamie.status).toBe('responded');
    expect(jamie.recurringRules).toHaveLength(1);
    expect(jamie.recurringRules[0].label).toBe('Office Work');
    expect(jamie.recurringRules[0].exceptions).toContain('2026-12-08');

    // Consensus only finds Tue 2026-12-08 free because Mon & Wed are blocked by Office Work
    const consensus = computeConsensus(
      linkJson.state.event,
      linkJson.state.participants,
      new Set(),
      'en',
      (k) => k
    );
    expect(consensus.matches).toHaveLength(1);
    expect(consensus.matches[0].dateStart).toBe('2026-12-08');
  });

  it('pushes confirmed SyncSlot edits to linked Discord Scheduled Event and poll announcement embed', async () => {
    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;
    process.env.DISCORD_BOT_TOKEN = 'bot-tok';
    process.env.NEXT_PUBLIC_APP_URL = 'https://syncslot.test';

    const discordRequests: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      discordRequests.push({ url, method, body });

      if (url === `${DISCORD_API_BASE}/channels/ch-1/messages` && method === 'POST') {
        return new Response(JSON.stringify({ id: 'msg-sync-1', channel_id: 'ch-1' }), { status: 200 });
      }
      if (url === `${DISCORD_API_BASE}/channels/ch-1/messages/msg-sync-1` && method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'msg-sync-1', channel_id: 'ch-1' }), { status: 200 });
      }
      if (url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events` && method === 'POST') {
        return new Response(JSON.stringify({ id: 'se-sync-99' }), { status: 200 });
      }
      if (
        url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events/se-sync-99?with_user_count=true` &&
        method === 'GET'
      ) {
        return new Response(
          JSON.stringify({
            id: 'se-sync-99',
            guild_id: 'dev-guild-1',
            name: 'Game Night',
            scheduled_start_time: '2026-09-10T11:00:00.000Z',
            status: 1,
            entity_type: 3,
          }),
          { status: 200 }
        );
      }
      if (
        url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events/se-sync-99` &&
        method === 'PATCH'
      ) {
        return new Response(JSON.stringify({ id: 'se-sync-99' }), { status: 200 });
      }
      if (url.includes('/guilds/dev-guild-1/scheduled-events/se-sync-99/users?')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const createRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Game Night',
          mode: 'dateOnly',
          searchStart: '2026-09-10',
          searchEnd: '2026-09-12',
          durationMode: 'fixed',
          durationValue: 1,
          location: 'Room A',
          discordGuildId: 'dev-guild-1',
          discordChannelId: 'ch-1',
        },
        hostCookie
      )
    );
    const { eventId } = await createRes.json();

    await announcePost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/discord/announce`, 'POST', {}, hostCookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/confirm`,
        'POST',
        { keys: ['2026-09-11'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventId }) }
    );
    await publishPost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/discord/publish`, 'POST', {}, hostCookie),
      { params: Promise.resolve({ id: eventId }) }
    );

    discordRequests.length = 0;

    const patchRes = await eventPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}`,
        'PATCH',
        { title: 'Board Game Marathon', location: 'Cafe Central', description: 'Bring snacks' },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(patchRes.status).toBe(200);

    const sePatch = discordRequests.find(
      (r) =>
        r.url === `${DISCORD_API_BASE}/guilds/dev-guild-1/scheduled-events/se-sync-99` &&
        r.method === 'PATCH'
    );
    expect(sePatch?.body?.name).toBe('Board Game Marathon');
    expect(sePatch?.body?.entity_metadata).toEqual({ location: 'Cafe Central' });
    expect(String(sePatch?.body?.description)).toContain('Bring snacks');

    const msgPatch = discordRequests.find(
      (r) =>
        r.url === `${DISCORD_API_BASE}/channels/ch-1/messages/msg-sync-1` &&
        r.method === 'PATCH'
    );
    expect(msgPatch).toBeDefined();
    expect((msgPatch?.body?.embeds as Array<{ title?: string }>)[0]?.title).toBe(
      'Board Game Marathon'
    );
  });
});

async function createSessionAndCookieForTestUser(userId: string, guildId: string): Promise<string> {
  const { createSessionCookieValue } = await import('@/lib/server/auth');
  const val = createSessionCookieValue({
    userId,
    guilds: [{ id: guildId, name: 'SyncSlot Dev Server', icon: null, permissions: '0' }],
  });
  return `${SESSION_COOKIE_NAME}=${val}`;
}
