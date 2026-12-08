import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as devLoginPost } from '@/app/api/auth/dev-login/route';
import { GET as discordGuildsGet } from '@/app/api/discord/guilds/route';
import { POST as confirmPost } from '@/app/api/events/[id]/confirm/route';
import { POST as announcePost } from '@/app/api/events/[id]/discord/announce/route';
import { POST as publishPost } from '@/app/api/events/[id]/discord/publish/route';
import { POST as participantsPost } from '@/app/api/events/[id]/participants/route';
import { PATCH as participantPatch } from '@/app/api/events/[id]/participants/[pid]/route';
import { POST as eventsPost } from '@/app/api/events/route';
import { generateMetadata } from '@/app/e/[id]/page';
import { SESSION_COOKIE_NAME } from '@/lib/server/auth';
import {
  DISCORD_API_BASE,
  DiscordApiError,
  SYNCSLOT_EMBED_COLOR,
  createOrUpdateScheduledEvent,
  isDiscordBotConfigured,
  listBotGuilds,
  listGuildChannels,
  postConfirmedAnnouncement,
  postOrUpdatePollAnnouncement,
} from '@/lib/server/discordApi';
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
      startMin: 1140, // 19:00 UTC
      endMin: 1260, // 21:00 UTC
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
      scheduled_start_time: '2026-08-03T19:00:00.000Z',
      scheduled_end_time: '2026-08-03T21:00:00.000Z',
    });
    expect(calls[1].body.entity_metadata).toBeUndefined();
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
    const startUnix = Math.floor(Date.parse('2026-08-03T19:00:00.000Z') / 1000);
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
});
