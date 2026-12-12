import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as devLoginPost } from '@/app/api/auth/dev-login/route';
import { POST as activityAuthPost } from '@/app/api/auth/discord/activity/route';
import { GET as discordCallbackGet } from '@/app/api/auth/discord/callback/route';
import { GET as discordStartGet } from '@/app/api/auth/discord/route';
import { POST as logoutPost } from '@/app/api/auth/logout/route';
import { GET as authMeGet, PATCH as authMePatch } from '@/app/api/auth/me/route';
import { POST as confirmPost } from '@/app/api/events/[id]/confirm/route';
import {
  DELETE as participantDelete,
  PATCH as participantPatch,
} from '@/app/api/events/[id]/participants/[pid]/route';
import { POST as participantsPost } from '@/app/api/events/[id]/participants/route';
import { POST as rejoinPost } from '@/app/api/events/[id]/rejoin/route';
import { DELETE as eventDelete, GET as eventGet, PATCH as eventPatch } from '@/app/api/events/[id]/route';
import { POST as unlockPost } from '@/app/api/events/[id]/unlock/route';
import { GET as eventsGet, POST as eventsPost } from '@/app/api/events/route';
import { GET as calendarGet } from '@/app/api/calendar/route';
import {
  DELETE as busyBlocksDelete,
  GET as busyBlocksGet,
  POST as busyBlocksPost,
} from '@/app/api/me/busy-blocks/route';
import { GET as routinesGet, PUT as routinesPut } from '@/app/api/me/routines/route';
import { computeConsensus, getUnitBusyDetails } from '@/lib/consensus';
import { PRESET_COLORS } from '@/lib/colors';
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createSessionCookieValue,
  isGuildAllowedByApp,
  parseSessionCookieValue,
} from '@/lib/server/auth';
import { expandSlotsRange } from '@/lib/dates';
import { getRepo } from '@/lib/server/eventService';

function extractCookiePair(res: Response, cookieName: string): string | null {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const header of setCookies) {
    const firstPart = header.split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx === -1) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    if (name === cookieName) {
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

describe('Discord OAuth, Verified Ownership, Guild Gating & Routines API', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncslot-discord-auth-'));
  const tempDb = path.join(tempDir, 'discord-auth.db');
  const origEnv = { ...process.env };

  beforeAll(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.EVENTS_DB_PATH = tempDb;
    process.env.SESSION_SECRET = 'vitest-discord-auth-secret';
    delete process.env.DISCORD_CLIENT_ID;
    delete process.env.DISCORD_CLIENT_SECRET;
    process.env.ENABLE_DEV_AUTH = 'true';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = {
      ...origEnv,
      EVENTS_DB_PATH: tempDb,
      SESSION_SECRET: 'vitest-discord-auth-secret',
      ENABLE_DEV_AUTH: 'true',
    };
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.DISCORD_CLIENT_ID;
    delete process.env.DISCORD_CLIENT_SECRET;
    delete process.env.DISCORD_ALLOWED_GUILD_IDS;
  });

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it('rejects tampered session cookies and enforces isGuildAllowedByApp', () => {
    const signed = createSessionCookieValue({
      userId: 'user-99',
      guilds: [{ id: 'guild-a', name: 'Alpha', icon: null, permissions: '0' }],
    });
    expect(parseSessionCookieValue(signed)?.userId).toBe('user-99');

    const [payloadB64, sigB64] = signed.split('.');
    const tamperedSig = `${sigB64.slice(0, -2)}AA`;
    expect(parseSessionCookieValue(`${payloadB64}.${tamperedSig}`)).toBeNull();
    expect(parseSessionCookieValue(`tampered.${sigB64}`)).toBeNull();

    delete process.env.DISCORD_ALLOWED_GUILD_IDS;
    expect(isGuildAllowedByApp(['guild-a'])).toBe(true);

    process.env.DISCORD_ALLOWED_GUILD_IDS = 'guild-b, guild-c';
    expect(isGuildAllowedByApp(['guild-a'])).toBe(false);
    expect(isGuildAllowedByApp(['guild-a', 'guild-c'])).toBe(true);
  });

  it('handles Discord OAuth start, state verification, next sanitization, guild gating, and callback session creation', async () => {
    // Unconfigured -> redirects to /account?error=discord_not_configured
    const unconfiguredRes = await discordStartGet(new Request('http://localhost:3000/api/auth/discord'));
    expect(unconfiguredRes.status).toBe(307);
    expect(unconfiguredRes.headers.get('location')).toBe(
      'http://localhost:3000/account?error=discord_not_configured'
    );

    process.env.DISCORD_CLIENT_ID = 'client-123';
    process.env.DISCORD_CLIENT_SECRET = 'secret-456';

    // Open redirect attempt in ?next= is sanitized to '/'
    const openRedirectRes = await discordStartGet(
      new Request('http://localhost:3000/api/auth/discord?next=//evil.example/phish')
    );
    expect(openRedirectRes.status).toBe(307);
    const authRedirect = new URL(openRedirectRes.headers.get('location')!);
    expect(authRedirect.origin).toBe('https://discord.com');
    expect(authRedirect.pathname).toBe('/oauth2/authorize');
    expect(authRedirect.searchParams.get('scope')).toBe('identify guilds');
    const state = authRedirect.searchParams.get('state')!;
    expect(state.length).toBeGreaterThan(10);

    const stateCookiePair = extractCookiePair(openRedirectRes, OAUTH_STATE_COOKIE_NAME);
    expect(stateCookiePair).toBeTruthy();

    // State mismatch rejected
    const badStateRes = await discordCallbackGet(
      new Request(`http://localhost:3000/api/auth/discord/callback?code=abc&state=wrong`, {
        headers: { cookie: stateCookiePair! },
      })
    );
    expect(badStateRes.status).toBe(307);
    expect(badStateRes.headers.get('location')).toBe(
      'http://localhost:3000/account?error=oauth_state_mismatch'
    );

    // Valid start with safe relative ?next=/e/abc
    const startRes = await discordStartGet(
      new Request('http://localhost:3000/api/auth/discord?next=%2Fe%2Fabc')
    );
    const validState = new URL(startRes.headers.get('location')!).searchParams.get('state')!;
    const validStateCookie = extractCookiePair(startRes, OAUTH_STATE_COOKIE_NAME)!;

    // Mock Discord API fetch for token + @me + @me/guilds
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://discord.com/api/oauth2/token') {
        return new Response(JSON.stringify({ access_token: 'tok-xyz' }), { status: 200 });
      }
      if (url === 'https://discord.com/api/users/@me') {
        return new Response(
          JSON.stringify({
            id: '555000111222',
            username: 'discord_alice',
            global_name: 'Alice D.',
            avatar: 'avhash123',
          }),
          { status: 200 }
        );
      }
      if (url === 'https://discord.com/api/users/@me/guilds') {
        return new Response(
          JSON.stringify([
            { id: 'guild-allowed', name: 'Allowed Guild', icon: null, permissions: '8' },
            { id: 'guild-other-hidden', name: 'Hidden Other Guild', icon: null, permissions: '0' },
          ]),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    // Denied if DISCORD_ALLOWED_GUILD_IDS doesn't match
    process.env.DISCORD_ALLOWED_GUILD_IDS = 'other-guild';
    const deniedRes = await discordCallbackGet(
      new Request(`http://localhost:3000/api/auth/discord/callback?code=ok&state=${validState}`, {
        headers: { cookie: validStateCookie },
      })
    );
    expect(deniedRes.status).toBe(307);
    expect(deniedRes.headers.get('location')).toBe(
      'http://localhost:3000/account?error=guild_not_allowed'
    );

    // Allowed guild succeeds, sets signed session cookie, redirects to /e/abc
    process.env.DISCORD_ALLOWED_GUILD_IDS = 'guild-allowed';
    const okRes = await discordCallbackGet(
      new Request(`http://localhost:3000/api/auth/discord/callback?code=ok&state=${validState}`, {
        headers: { cookie: validStateCookie },
      })
    );
    expect(fetchMock).toHaveBeenCalled();
    expect(okRes.status).toBe(307);
    expect(okRes.headers.get('location')).toBe('http://localhost:3000/e/abc');

    const sessionCookie = extractCookiePair(okRes, SESSION_COOKIE_NAME);
    expect(sessionCookie).toBeTruthy();

    const meRes = await authMeGet(
      new Request('http://localhost:3000/api/auth/me', { headers: { cookie: sessionCookie! } })
    );
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.user.id).toBe('555000111222');
    expect(meJson.user.globalName).toBe('Alice D.');
    expect(meJson.user.avatarUrl).toBe('https://cdn.discordapp.com/avatars/555000111222/avhash123.png');
    expect(meJson.guilds).toHaveLength(1);
    expect(meJson.guilds[0].id).toBe('guild-allowed');
  });

  it('persists user_routines via /api/me/routines and applies them on participant join', async () => {
    const loginRes = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    expect(loginRes.status).toBe(200);
    const memberCookie = extractCookiePair(loginRes, SESSION_COOKIE_NAME)!;

    // Unauthenticated rejected
    const unauthRoutines = await routinesGet(new Request('http://localhost:3000/api/me/routines'));
    expect(unauthRoutines.status).toBe(401);

    // Save routines
    const putRes = await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              label: 'Morning Standup',
              days: [0, 2, 4],
              startMin: 540,
              endMin: 600,
              isPublicLabel: true,
              enabled: true,
            },
          ],
        },
        memberCookie
      )
    );
    expect(putRes.status).toBe(200);
    const putJson = await putRes.json();
    expect(putJson.routines).toHaveLength(1);
    expect(putJson.routines[0].label).toBe('Morning Standup');

    const getRes = await routinesGet(
      new Request('http://localhost:3000/api/me/routines', { headers: { cookie: memberCookie } })
    );
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).routines).toHaveLength(1);

    // Update defaultColor via PATCH /api/auth/me
    const colorRes = await authMePatch(
      jsonRequest('http://localhost:3000/api/auth/me', 'PATCH', { defaultColor: '#8b5cf6' }, memberCookie)
    );
    expect(colorRes.status).toBe(200);
    expect((await colorRes.json()).user.defaultColor).toBe('#8b5cf6');

    // Host creates an event
    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const createRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Team Sync',
          mode: 'timeSlot',
          searchStart: '2026-06-01',
          searchEnd: '2026-06-05',
          dayStartMin: 540,
          dayEndMin: 1080,
          durationMode: 'fixed',
          durationValue: 2,
        },
        hostCookie
      )
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();

    // Member joins with applySavedRoutines: true -> copies user_routines into recurring_rules
    const joinRes = await participantsPost(
      jsonRequest(
        `http://localhost:3000/api/events/${created.eventId}/participants`,
        'POST',
        { applySavedRoutines: true },
        memberCookie
      ),
      { params: Promise.resolve({ id: created.eventId }) }
    );
    expect(joinRes.status).toBe(201);
    const joined = await joinRes.json();
    const memberParticipant = joined.state.participants.find(
      (p: { id: string }) => p.id === joined.participantId
    );
    expect(memberParticipant.name).toBe('Jamie');
    expect(memberParticipant.color).toBe('#8b5cf6');
    expect(memberParticipant.recurringRules).toHaveLength(1);
    expect(memberParticipant.recurringRules[0].label).toBe('Morning Standup');

    // Duplicate join returns 409 ALREADY_JOINED
    const dupRes = await participantsPost(
      jsonRequest(
        `http://localhost:3000/api/events/${created.eventId}/participants`,
        'POST',
        {},
        memberCookie
      ),
      { params: Promise.resolve({ id: created.eventId }) }
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).error).toBe('ALREADY_JOINED');

    // Rejoin endpoint resolves current Discord session participant
    const rejoinRes = await rejoinPost(
      jsonRequest(`http://localhost:3000/api/events/${created.eventId}/rejoin`, 'POST', {}, memberCookie),
      { params: Promise.resolve({ id: created.eventId }) }
    );
    expect(rejoinRes.status).toBe(200);
    expect((await rejoinRes.json()).participantId).toBe(joined.participantId);
  });

  it('enforces verified Discord ownership and guild-restricted access across event endpoints', async () => {
    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const member1Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    const member1Cookie = extractCookiePair(member1Login, SESSION_COOKIE_NAME)!;

    const member2Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member2' })
    );
    const member2Cookie = extractCookiePair(member2Login, SESSION_COOKIE_NAME)!;

    // Create a guild-restricted event on dev-guild-1
    const createRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Guild Only Raid',
          mode: 'dateOnly',
          searchStart: '2026-07-01',
          searchEnd: '2026-07-05',
          durationMode: 'fixed',
          durationValue: 1,
          discordGuildId: 'dev-guild-1',
          discordGuildName: 'SyncSlot Dev Server',
          restrictToGuild: true,
        },
        hostCookie
      )
    );
    expect(createRes.status).toBe(201);
    const { eventId, hostToken } = await createRes.json();

    // Unauthenticated GET /api/events/[id] -> 401
    const unauthGet = await eventGet(new Request(`http://localhost:3000/api/events/${eventId}`), {
      params: Promise.resolve({ id: eventId }),
    });
    expect(unauthGet.status).toBe(401);

    // Outsider signed session NOT in dev-guild-1 -> 403 GUILD_RESTRICTED
    const outsiderCookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(
      createSessionCookieValue({
        userId: 'outsider-1',
        guilds: [{ id: 'other-guild', name: 'Other', icon: null, permissions: '0' }],
      })
    )}`;
    const outsiderGet = await eventGet(
      new Request(`http://localhost:3000/api/events/${eventId}`, {
        headers: { cookie: outsiderCookie },
      }),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(outsiderGet.status).toBe(403);
    expect((await outsiderGet.json()).error).toBe('GUILD_RESTRICTED');

    // Member1 (in dev-guild-1) can view and sees event in GET /api/events dashboard
    const m1Dash = await eventsGet(
      new Request('http://localhost:3000/api/events', { headers: { cookie: member1Cookie } })
    );
    expect(m1Dash.status).toBe(200);
    const dashItem = (await m1Dash.json()).events.find((e: { id: string }) => e.id === eventId);
    expect(dashItem).toBeDefined();
    expect(dashItem.role).toBe('guild');

    // Member1 joins
    const joinRes = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/participants`, 'POST', {}, member1Cookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(joinRes.status).toBe(201);
    const { participantId: m1Pid } = await joinRes.json();

    // Member2 cannot edit Member1's participant record (403 FORBIDDEN_PARTICIPANT)
    const m2TamperRes = await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/participants/${m1Pid}`,
        'PATCH',
        { status: 'responded' },
        member2Cookie
      ),
      { params: Promise.resolve({ id: eventId, pid: m1Pid }) }
    );
    expect(m2TamperRes.status).toBe(403);

    // Member1 CAN edit their own participant record
    const m1UpdateRes = await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/participants/${m1Pid}`,
        'PATCH',
        { status: 'responded', manualBusy: ['2026-07-02'] },
        member1Cookie
      ),
      { params: Promise.resolve({ id: eventId, pid: m1Pid }) }
    );
    expect(m1UpdateRes.status).toBe(200);

    // Member1 cannot PATCH/confirm/unlock event even if they somehow pass a legacy hostToken header
    const m1PatchEvent = await eventPatch(
      new Request(`http://localhost:3000/api/events/${eventId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          cookie: member1Cookie,
          'x-host-token': hostToken,
        },
        body: JSON.stringify({ title: 'Hijacked' }),
      }),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(m1PatchEvent.status).toBe(403);

    const m1Confirm = await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/confirm`,
        'POST',
        { keys: expandSlotsRange('2026-07-03', 540, 600) },
        member1Cookie
      ),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(m1Confirm.status).toBe(403);

    // Host CAN update, confirm, unlock, and remove participant
    const hostConfirm = await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/confirm`,
        'POST',
        { keys: ['2026-07-03'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(hostConfirm.status).toBe(200);
    expect((await hostConfirm.json()).event.status).toBe('confirmed');

    const hostUnlock = await unlockPost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/unlock`, 'POST', {}, hostCookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(hostUnlock.status).toBe(200);
    expect((await hostUnlock.json()).event.status).toBe('polling');

    // Member2 cannot delete Member1 (403); Member1 CAN leave themselves (200); Host CAN remove Member1 (200)
    const m2Delete = await participantDelete(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/participants/${m1Pid}`, 'DELETE', undefined, member2Cookie),
      { params: Promise.resolve({ id: eventId, pid: m1Pid }) }
    );
    expect(m2Delete.status).toBe(403);

    const m1SelfLeave = await participantDelete(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/participants/${m1Pid}`, 'DELETE', undefined, member1Cookie),
      { params: Promise.resolve({ id: eventId, pid: m1Pid }) }
    );
    expect(m1SelfLeave.status).toBe(200);
    expect((await m1SelfLeave.json()).participants).toHaveLength(1);

    const rejoinAgain = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/participants`, 'POST', {}, member1Cookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(rejoinAgain.status).toBe(201);
    const m1Pid2 = (await rejoinAgain.json()).participantId as string;

    const hostDelete = await participantDelete(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/participants/${m1Pid2}`, 'DELETE', undefined, hostCookie),
      { params: Promise.resolve({ id: eventId, pid: m1Pid2 }) }
    );
    expect(hostDelete.status).toBe(200);
    expect((await hostDelete.json()).participants).toHaveLength(1);

    // Member1 cannot delete event (403), Host CAN delete event (200) and event becomes 404
    const m1DeleteEvent = await eventDelete(
      jsonRequest(`http://localhost:3000/api/events/${eventId}`, 'DELETE', undefined, member1Cookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(m1DeleteEvent.status).toBe(403);

    const hostDeleteEvent = await eventDelete(
      jsonRequest(`http://localhost:3000/api/events/${eventId}`, 'DELETE', undefined, hostCookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(hostDeleteEvent.status).toBe(200);
    expect(await hostDeleteEvent.json()).toEqual({ ok: true });

    const getDeletedEvent = await eventGet(
      new Request(`http://localhost:3000/api/events/${eventId}`, { headers: { cookie: hostCookie } }),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(getDeletedEvent.status).toBe(404);

    // Logout clears cookie
    const logoutRes = await logoutPost(new Request('http://localhost:3000/api/auth/logout', { method: 'POST' }));
    expect(logoutRes.status).toBe(200);
    expect(extractCookiePair(logoutRes, SESSION_COOKIE_NAME)).toBe(`${SESSION_COOKIE_NAME}=`);
  });

  it('keeps session cookie small for users in 100 Discord guilds while preserving guilds in DB', async () => {
    process.env.DISCORD_CLIENT_ID = 'client-123';
    process.env.DISCORD_CLIENT_SECRET = 'secret-456';
    process.env.DISCORD_REDIRECT_URI = 'http://localhost:3000/api/auth/discord/callback';

    const authRes = await discordStartGet(new Request('http://localhost:3000/api/auth/discord?next=/'));
    const stateCookie = extractCookiePair(authRes, OAUTH_STATE_COOKIE_NAME);
    const authUrl = new URL(authRes.headers.get('location')!);
    const state = authUrl.searchParams.get('state')!;

    const manyGuilds = Array.from({ length: 100 }, (_, i) => ({
      id: `guild-${i + 1}`,
      name: `Very Long Discord Community Server Name #${i + 1}`,
      icon: `iconhash_${i + 1}_abcdef1234567890`,
      permissions: '2147483647',
    }));

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://discord.com/api/oauth2/token') {
        return new Response(JSON.stringify({ access_token: 'tok-100' }), { status: 200 });
      }
      if (url === 'https://discord.com/api/users/@me') {
        return new Response(
          JSON.stringify({ id: '999888777666', username: 'many_servers', global_name: 'Many Servers' }),
          { status: 200 }
        );
      }
      if (url === 'https://discord.com/api/users/@me/guilds') {
        return new Response(JSON.stringify(manyGuilds), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      const cbRes = await discordCallbackGet(
        new Request(`http://localhost:3000/api/auth/discord/callback?code=c100&state=${state}`, {
          headers: { cookie: stateCookie! },
        })
      );
      expect(cbRes.status).toBe(307);

      const sessionCookie = extractCookiePair(cbRes, SESSION_COOKIE_NAME);
      expect(sessionCookie).toBeTruthy();
      expect(sessionCookie!.length).toBeLessThan(512);

      const meRes = await authMeGet(
        new Request('http://localhost:3000/api/auth/me', {
          headers: { cookie: sessionCookie! },
        })
      );
      expect(meRes.status).toBe(200);
      const meJson = await meRes.json();
      expect(meJson.user.id).toBe('999888777666');
      expect(meJson.guilds).toHaveLength(100);
      expect(meJson.guilds[99].id).toBe('guild-100');

      const createRes = await eventsPost(
        jsonRequest(
          'http://localhost:3000/api/events',
          'POST',
          {
            title: 'Guild 100 Event',
            mode: 'dateOnly',
            searchStart: '2026-08-01',
            searchEnd: '2026-08-05',
            durationMode: 'fixed',
            durationValue: 1,
            discordGuildId: 'guild-100',
            restrictToGuild: true,
          },
          sessionCookie!
        )
      );
      expect(createRes.status).toBe(201);
      const { eventId } = await createRes.json();

      const getRes = await eventGet(
        new Request(`http://localhost:3000/api/events/${eventId}`, {
          headers: { cookie: sessionCookie! },
        }),
        { params: Promise.resolve({ id: eventId }) }
      );
      expect(getRes.status).toBe(200);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('persists account busy blocks, propagates across events & consensus, and powers /api/calendar with privacy', async () => {
    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const m1Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    const m1Cookie = extractCookiePair(m1Login, SESSION_COOKIE_NAME)!;

    // Member1 adds a private specific busy date and a public specific busy date
    const createPrivateBlock = await busyBlocksPost(
      jsonRequest(
        'http://localhost:3000/api/me/busy-blocks',
        'POST',
        {
          dateStart: '2026-09-10',
          dateEnd: '2026-09-10',
          startMin: null,
          endMin: null,
          label: 'Private Doctor Visit',
          isPublicLabel: false,
        },
        m1Cookie
      )
    );
    expect(createPrivateBlock.status).toBe(201);
    const privateBlockId = (await createPrivateBlock.json()).busyBlock.id as string;

    const createPublicBlock = await busyBlocksPost(
      jsonRequest(
        'http://localhost:3000/api/me/busy-blocks',
        'POST',
        {
          dateStart: '2026-09-12',
          dateEnd: '2026-09-12',
          startMin: 600,
          endMin: 720,
          label: 'Public Exam',
          isPublicLabel: true,
        },
        m1Cookie
      )
    );
    expect(createPublicBlock.status).toBe(201);

    const listBlocksRes = await busyBlocksGet(
      new Request('http://localhost:3000/api/me/busy-blocks', { headers: { cookie: m1Cookie } })
    );
    expect(listBlocksRes.status).toBe(200);
    expect((await listBlocksRes.json()).busyBlocks).toHaveLength(2);

    // Host creates a dateOnly event spanning Sep 10-11, Member1 joins & marks responded with NO per-event busy
    const createEv = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'September Hangout',
          mode: 'dateOnly',
          searchStart: '2026-09-10',
          searchEnd: '2026-09-11',
          durationMode: 'fixed',
          durationValue: 1,
        },
        hostCookie
      )
    );
    expect(createEv.status).toBe(201);
    const { eventId } = await createEv.json();

    const joinRes = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventId}/participants`, 'POST', {}, m1Cookie),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(joinRes.status).toBe(201);
    const { participantId: m1Pid } = await joinRes.json();

    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventId}/participants/${m1Pid}`,
        'PATCH',
        { status: 'responded' },
        m1Cookie
      ),
      { params: Promise.resolve({ id: eventId, pid: m1Pid }) }
    );

    // Host fetches event: Member1 has accountBusyBlocks for 2026-09-10 with private label stripped
    const hostViewRes = await eventGet(
      new Request(`http://localhost:3000/api/events/${eventId}`, { headers: { cookie: hostCookie } }),
      { params: Promise.resolve({ id: eventId }) }
    );
    expect(hostViewRes.status).toBe(200);
    const hostView = await hostViewRes.json();
    const m1InEvent = hostView.participants.find((p: { id: string }) => p.id === m1Pid);
    expect(m1InEvent.accountBusyBlocks).toHaveLength(1);
    expect(m1InEvent.accountBusyBlocks[0].dateStart).toBe('2026-09-10');
    expect(m1InEvent.accountBusyBlocks[0].label).toBe('');

    // Consensus ranks 2026-09-11 as the only free match and excludes 2026-09-10 where Member1 is busy
    const consensus = computeConsensus(
      hostView.event,
      hostView.participants,
      new Set(),
      'en',
      (k) => k
    );
    expect(consensus.matches).toHaveLength(1);
    expect(consensus.matches[0].dateStart).toBe('2026-09-11');
    expect(consensus.matches[0].freeCount).toBe(1);

    const sep10Details = getUnitBusyDetails(
      'dateOnly',
      hostView.participants,
      '2026-09-10',
      null,
      'Busy',
      'Recurring'
    );
    expect(sep10Details.freeList).toHaveLength(0);
    expect(sep10Details.busyList).toHaveLength(1);
    expect(sep10Details.busyList[0].participant.id).toBe(m1Pid);

    // Host fetches /api/calendar?month=2026-09: sees Member1 with private label stripped & public label preserved
    const calRes = await calendarGet(
      new Request('http://localhost:3000/api/calendar?month=2026-09', { headers: { cookie: hostCookie } })
    );
    expect(calRes.status).toBe(200);
    const calJson = await calRes.json();
    const m1Cal = calJson.members.find((m: { id: string }) => m.id === 'dev-member-1');
    expect(m1Cal).toBeDefined();
    expect(m1Cal.busyBlocks).toHaveLength(2);
    expect(m1Cal.busyBlocks.find((b: { dateStart: string }) => b.dateStart === '2026-09-10').label).toBe('');
    expect(m1Cal.busyBlocks.find((b: { dateStart: string }) => b.dateStart === '2026-09-12').label).toBe('Public Exam');

    // Member1 deletes the private block
    const delRes = await busyBlocksDelete(
      new Request(`http://localhost:3000/api/me/busy-blocks?id=${encodeURIComponent(privateBlockId)}`, {
        method: 'DELETE',
        headers: { cookie: m1Cookie },
      })
    );
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).busyBlocks).toHaveLength(1);
  });

  it('blocks attending members on confirmed events across other events and /api/calendar, respects conflicts & guild privacy, and clears on remove/unlock/delete', async () => {
    const repo = await getRepo();

    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const m1Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    const m1Cookie = extractCookiePair(m1Login, SESSION_COOKIE_NAME)!;

    const m2Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member2' })
    );
    const m2Cookie = extractCookiePair(m2Login, SESSION_COOKIE_NAME)!;

    // Create Event A (timeSlot) on 2026-10-10 13:00-18:00 restricted to dev-guild-1
    const createARes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Confirmed Raid',
          mode: 'timeSlot',
          searchStart: '2026-10-10',
          searchEnd: '2026-10-10',
          dayStartMin: 780, // 13:00
          dayEndMin: 1080, // 18:00
          durationMode: 'fixed',
          durationValue: 4, // 2h
          discordGuildId: 'dev-guild-1',
          restrictToGuild: true,
        },
        hostCookie
      )
    );
    expect(createARes.status).toBe(201);
    const { eventId: eventAId } = await createARes.json();

    // Create Event B (timeSlot) on 2026-10-10 13:00-18:00 (unrestricted)
    const createBRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Competing Meetup',
          mode: 'timeSlot',
          searchStart: '2026-10-10',
          searchEnd: '2026-10-10',
          dayStartMin: 780,
          dayEndMin: 1080,
          durationMode: 'fixed',
          durationValue: 2, // 1h
        },
        hostCookie
      )
    );
    expect(createBRes.status).toBe(201);
    const { eventId: eventBId } = await createBRes.json();

    // Member1 joins Event A and responds free
    const joinAM1 = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventAId}/participants`, 'POST', {}, m1Cookie),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(joinAM1.status).toBe(201);
    const m1InA = (await joinAM1.json()).participantId as string;
    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/participants/${m1InA}`,
        'PATCH',
        { status: 'responded', manualBusy: [] },
        m1Cookie
      ),
      { params: Promise.resolve({ id: eventAId, pid: m1InA }) }
    );

    // Member2 joins Event A, marks 14:00 (840) busy (conflicts with 14:00-16:00), and responds
    const joinAM2 = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventAId}/participants`, 'POST', {}, m2Cookie),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(joinAM2.status).toBe(201);
    const m2InA = (await joinAM2.json()).participantId as string;
    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/participants/${m2InA}`,
        'PATCH',
        { status: 'responded', manualBusy: ['2026-10-10|840'] },
        m2Cookie
      ),
      { params: Promise.resolve({ id: eventAId, pid: m2InA }) }
    );

    // Member1 and Member2 join Event B and respond free
    const joinBM1 = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventBId}/participants`, 'POST', {}, m1Cookie),
      { params: Promise.resolve({ id: eventBId }) }
    );
    const m1InB = (await joinBM1.json()).participantId as string;
    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventBId}/participants/${m1InB}`,
        'PATCH',
        { status: 'responded', manualBusy: [] },
        m1Cookie
      ),
      { params: Promise.resolve({ id: eventBId, pid: m1InB }) }
    );

    const joinBM2 = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${eventBId}/participants`, 'POST', {}, m2Cookie),
      { params: Promise.resolve({ id: eventBId }) }
    );
    const m2InB = (await joinBM2.json()).participantId as string;
    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${eventBId}/participants/${m2InB}`,
        'PATCH',
        { status: 'responded', manualBusy: [] },
        m2Cookie
      ),
      { params: Promise.resolve({ id: eventBId, pid: m2InB }) }
    );

    // 1. While Event A is still polling, nobody has a confirmedEvent busy block in Event B or /api/calendar
    const eventBBeforeConfirm = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${eventBId}`, { headers: { cookie: hostCookie } }),
        { params: Promise.resolve({ id: eventBId }) }
      )
    ).json();
    for (const p of eventBBeforeConfirm.participants) {
      const confirmedBlocks = (p.accountBusyBlocks || []).filter(
        (b: { source?: string }) => b.source === 'confirmedEvent'
      );
      expect(confirmedBlocks).toHaveLength(0);
    }

    const calBeforeConfirm = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-10', { headers: { cookie: hostCookie } })
      )
    ).json();
    for (const m of calBeforeConfirm.members) {
      const confirmedBlocks = m.busyBlocks.filter(
        (b: { source?: string }) => b.source === 'confirmedEvent'
      );
      expect(confirmedBlocks).toHaveLength(0);
    }

    // 2. Host confirms Event A on 2026-10-10 14:00-16:00 (840..930)
    const confirmRes = await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/confirm`,
        'POST',
        { keys: ['2026-10-10|840', '2026-10-10|870', '2026-10-10|900', '2026-10-10|930'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(confirmRes.status).toBe(200);

    // Self-exclusion: viewing Event A itself does NOT list Event A in accountBusyBlocks
    const selfAJson = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${eventAId}`, { headers: { cookie: hostCookie } }),
        { params: Promise.resolve({ id: eventAId }) }
      )
    ).json();
    for (const p of selfAJson.participants) {
      const selfBlocks = (p.accountBusyBlocks || []).filter(
        (b: { eventId?: string }) => b.eventId === eventAId
      );
      expect(selfBlocks).toHaveLength(0);
    }

    // Event B: Host and Member1 (attending) now have Confirmed Raid busy blocks; Member2 (conflicted) does NOT
    const eventBAfterConfirm = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${eventBId}`, { headers: { cookie: hostCookie } }),
        { params: Promise.resolve({ id: eventBId }) }
      )
    ).json();
    const bHost = eventBAfterConfirm.participants.find(
      (p: { discordUserId: string }) => p.discordUserId === 'dev-host-1'
    );
    const bM1 = eventBAfterConfirm.participants.find(
      (p: { discordUserId: string }) => p.discordUserId === 'dev-member-1'
    );
    const bM2 = eventBAfterConfirm.participants.find(
      (p: { discordUserId: string }) => p.discordUserId === 'dev-member-2'
    );

    expect(bHost.accountBusyBlocks).toHaveLength(1);
    expect(bHost.accountBusyBlocks[0]).toMatchObject({
      source: 'confirmedEvent',
      eventId: eventAId,
      label: 'Confirmed Raid',
      dateStart: '2026-10-10',
      startMin: 840,
      endMin: 960,
    });
    expect(bM1.accountBusyBlocks).toHaveLength(1);
    expect(bM1.accountBusyBlocks[0]).toMatchObject({
      source: 'confirmedEvent',
      eventId: eventAId,
      label: 'Confirmed Raid',
    });
    expect(
      bM2.accountBusyBlocks.filter((b: { source?: string }) => b.source === 'confirmedEvent')
    ).toHaveLength(0);
    expect(
      bM2.accountBusyBlocks.some(
        (b: { id: string; source?: string; startMin: number | null }) =>
          b.id.startsWith(`evsync:${eventAId}:`) && b.source === 'manual' && b.startMin === 840
      )
    ).toBe(true);

    // Consensus on Event B marks 14:00-16:00 unavailable for Member1 (so only 13:00-14:00 or 16:00-18:00 have 2/2 free)
    const consensusB = computeConsensus(
      eventBAfterConfirm.event,
      eventBAfterConfirm.participants,
      new Set(),
      'en',
      (k) => k
    );
    expect(consensusB.matches[0].freeCount).toBe(2);
    expect(consensusB.matches[0].keys).not.toContain('2026-10-10|840');

    // /api/calendar reflects Event A for Host & Member1, NOT Member2
    const calAfterConfirm = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-10', { headers: { cookie: hostCookie } })
      )
    ).json();
    const calHost = calAfterConfirm.members.find((m: { id: string }) => m.id === 'dev-host-1');
    const calM1 = calAfterConfirm.members.find((m: { id: string }) => m.id === 'dev-member-1');
    const calM2 = calAfterConfirm.members.find((m: { id: string }) => m.id === 'dev-member-2');
    expect(calHost.busyBlocks.some((b: { eventId?: string }) => b.eventId === eventAId)).toBe(true);
    expect(calM1.busyBlocks.some((b: { eventId?: string }) => b.eventId === eventAId)).toBe(true);
    expect(calM2.busyBlocks.some((b: { eventId?: string }) => b.eventId === eventAId)).toBe(false);

    // 3. Privacy: an outsider not in dev-guild-1 viewing Event B sees label stripped & no eventId
    await repo.upsertUser({
      id: 'outsider-user-1',
      username: 'outsider',
      global_name: 'Outsider',
      avatar_url: null,
      guilds_json: JSON.stringify([{ id: 'guild-other', name: 'Other', icon: null, permissions: '0' }]),
    });
    const outsiderCookie = `${SESSION_COOKIE_NAME}=${createSessionCookieValue({
      userId: 'outsider-user-1',
      guilds: [{ id: 'guild-other', name: 'Other', icon: null, permissions: '0' }],
    })}`;
    const outsiderViewB = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${eventBId}`, {
          headers: { cookie: outsiderCookie },
        }),
        { params: Promise.resolve({ id: eventBId }) }
      )
    ).json();
    const outsiderM1 = outsiderViewB.participants.find(
      (p: { discordUserId: string }) => p.discordUserId === 'dev-member-1'
    );
    expect(outsiderM1.accountBusyBlocks).toHaveLength(1);
    expect(outsiderM1.accountBusyBlocks[0].source).toBe('confirmedEvent');
    expect(outsiderM1.accountBusyBlocks[0].label).toBe('');
    expect(outsiderM1.accountBusyBlocks[0].eventId).toBeUndefined();

    // 4. Removing Member1 from Event A immediately releases Member1's busy block while Host stays blocked
    const removeM1Res = await participantDelete(
      new Request(`http://localhost:3000/api/events/${eventAId}/participants/${m1InA}`, {
        method: 'DELETE',
        headers: { cookie: hostCookie },
      }),
      { params: Promise.resolve({ id: eventAId, pid: m1InA }) }
    );
    expect(removeM1Res.status).toBe(200);

    const calAfterRemoveM1 = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-10', { headers: { cookie: hostCookie } })
      )
    ).json();
    expect(
      calAfterRemoveM1.members
        .find((m: { id: string }) => m.id === 'dev-member-1')
        .busyBlocks.some((b: { eventId?: string }) => b.eventId === eventAId)
    ).toBe(false);
    expect(
      calAfterRemoveM1.members
        .find((m: { id: string }) => m.id === 'dev-host-1')
        .busyBlocks.some((b: { eventId?: string }) => b.eventId === eventAId)
    ).toBe(true);

    // 5. Unlocking Event A immediately releases Host's busy block everywhere
    const unlockRes = await unlockPost(
      new Request(`http://localhost:3000/api/events/${eventAId}/unlock`, {
        method: 'POST',
        headers: { cookie: hostCookie },
      }),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(unlockRes.status).toBe(200);

    const calAfterUnlock = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-10', { headers: { cookie: hostCookie } })
      )
    ).json();
    expect(
      calAfterUnlock.members
        .find((m: { id: string }) => m.id === 'dev-host-1')
        .busyBlocks.some((b: { source?: string }) => b.source === 'confirmedEvent')
    ).toBe(false);

    // 6. Re-confirm Event A then delete/cancel Event A: busy block is immediately cleared from Event B & /api/calendar
    const reconfirmRes = await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${eventAId}/confirm`,
        'POST',
        { keys: ['2026-10-10|840', '2026-10-10|870', '2026-10-10|900', '2026-10-10|930'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(reconfirmRes.status).toBe(200);

    const calBeforeDelete = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-10', { headers: { cookie: hostCookie } })
      )
    ).json();
    expect(
      calBeforeDelete.members
        .find((m: { id: string }) => m.id === 'dev-host-1')
        .busyBlocks.some((b: { eventId?: string }) => b.eventId === eventAId)
    ).toBe(true);

    const deleteARes = await eventDelete(
      new Request(`http://localhost:3000/api/events/${eventAId}`, {
        method: 'DELETE',
        headers: { cookie: hostCookie },
      }),
      { params: Promise.resolve({ id: eventAId }) }
    );
    expect(deleteARes.status).toBe(200);

    const eventBAfterDelete = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${eventBId}`, { headers: { cookie: hostCookie } }),
        { params: Promise.resolve({ id: eventBId }) }
      )
    ).json();
    expect(
      eventBAfterDelete.participants.find(
        (p: { discordUserId: string }) => p.discordUserId === 'dev-host-1'
      ).accountBusyBlocks
    ).toHaveLength(0);

    const calAfterDelete = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-10', { headers: { cookie: hostCookie } })
      )
    ).json();
    expect(
      calAfterDelete.members
        .find((m: { id: string }) => m.id === 'dev-host-1')
        .busyBlocks.some((b: { eventId?: string }) => b.eventId === eventAId)
    ).toBe(false);
  });

  it('syncs in-event manualBusy to personal busy blocks, supports day-free + routine exclusions, and tracks confirmed event join/leave', async () => {
    const { POST: dayFreePost } = await import('@/app/api/me/day-free/route');

    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;

    const m1Login = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'member1' })
    );
    const m1Cookie = extractCookiePair(m1Login, SESSION_COOKIE_NAME)!;

    // 1. Host creates Event X (Dec 14-16 2026) and Member1 marks manualBusy inside Event X
    const createX = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Project Sync',
          mode: 'timeSlot',
          searchStart: '2026-12-14',
          searchEnd: '2026-12-16',
          dayStartMin: 540,
          dayEndMin: 1080,
          durationMode: 'fixed',
          durationValue: 2,
        },
        hostCookie
      )
    );
    const { eventId: evXId } = await createX.json();

    const joinM1X = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${evXId}/participants`, 'POST', {}, m1Cookie),
      { params: Promise.resolve({ id: evXId }) }
    );
    const m1PidX = (await joinM1X.json()).participantId as string;

    await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${evXId}/participants/${m1PidX}`,
        'PATCH',
        { status: 'responded', manualBusy: ['2026-12-14|600', '2026-12-14|615'] },
        m1Cookie
      ),
      { params: Promise.resolve({ id: evXId, pid: m1PidX }) }
    );

    // Synced to GET /api/me/busy-blocks
    const m1Blocks1 = await (
      await busyBlocksGet(
        new Request('http://localhost:3000/api/me/busy-blocks', { headers: { cookie: m1Cookie } })
      )
    ).json();
    const evSyncBlock = m1Blocks1.busyBlocks.find((b: { id: string }) =>
      b.id.startsWith(`evsync:${evXId}:`)
    );
    expect(evSyncBlock).toMatchObject({
      dateStart: '2026-12-14',
      startMin: 600,
      endMin: 630,
    });

    // Deleting the synced block from /api/me/busy-blocks removes manualBusy from Event X too
    await busyBlocksDelete(
      new Request(`http://localhost:3000/api/me/busy-blocks?id=${encodeURIComponent(evSyncBlock.id)}`, {
        method: 'DELETE',
        headers: { cookie: m1Cookie },
      })
    );
    const evXAfterBlockDelete = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${evXId}`, { headers: { cookie: m1Cookie } }),
        { params: Promise.resolve({ id: evXId }) }
      )
    ).json();
    expect(
      evXAfterBlockDelete.participants.find((p: { id: string }) => p.id === m1PidX).manualBusy
    ).toEqual([]);

    // 2. Routine with exclusion & POST /api/me/day-free
    await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              id: 'r-work-mon-fri',
              label: 'Weekday Job',
              days: [0, 1, 2, 3, 4],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: [],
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
          dateStart: '2026-12-14',
          dateEnd: '2026-12-16',
          startMin: null,
          endMin: null,
          label: 'Trip',
          isPublicLabel: true,
        },
        m1Cookie
      )
    );

    // Mark Tue 2026-12-15 free all day -> splits Dec 14-16 into Dec 14 and Dec 16, and adds 2026-12-15 to routine exceptions
    const dayFreeRes = await dayFreePost(
      jsonRequest('http://localhost:3000/api/me/day-free', 'POST', { date: '2026-12-15' }, m1Cookie)
    );
    expect(dayFreeRes.status).toBe(200);
    const dayFreeJson = await dayFreeRes.json();
    expect(dayFreeJson.exemptedRoutinesCount).toBe(1);

    const routinesAfter = await (
      await routinesGet(new Request('http://localhost:3000/api/me/routines', { headers: { cookie: m1Cookie } }))
    ).json();
    expect(routinesAfter.routines[0].exceptions).toContain('2026-12-15');

    const calDec = await (
      await calendarGet(
        new Request('http://localhost:3000/api/calendar?month=2026-12', { headers: { cookie: m1Cookie } })
      )
    ).json();
    const m1Cal = calDec.members.find((m: { id: string }) => m.id === 'dev-member-1');
    expect(m1Cal.busyBlocks.some((b: { dateStart: string; dateEnd: string }) => '2026-12-15' >= b.dateStart && '2026-12-15' <= b.dateEnd)).toBe(false);

    // 3. Joining a confirmed event adds it to /api/me/busy-blocks, leaving removes it
    await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${evXId}/confirm`,
        'POST',
        { keys: ['2026-12-15|900', '2026-12-15|915'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: evXId }) }
    );

    // Member1 leaves -> confirmed event disappears from /api/me/busy-blocks
    const leaveRes = await participantDelete(
      new Request(`http://localhost:3000/api/events/${evXId}/participants/${m1PidX}`, {
        method: 'DELETE',
        headers: { cookie: m1Cookie },
      }),
      { params: Promise.resolve({ id: evXId, pid: m1PidX }) }
    );
    expect(leaveRes.status).toBe(200);

    const blocksAfterLeave = await (
      await busyBlocksGet(
        new Request('http://localhost:3000/api/me/busy-blocks', { headers: { cookie: m1Cookie } })
      )
    ).json();
    expect(
      blocksAfterLeave.busyBlocks.some((b: { eventId?: string }) => b.eventId === evXId)
    ).toBe(false);

    // Member1 re-joins the confirmed event -> automatically responded & appears in /api/me/busy-blocks
    const rejoinConfirmed = await participantsPost(
      jsonRequest(`http://localhost:3000/api/events/${evXId}/participants`, 'POST', {}, m1Cookie),
      { params: Promise.resolve({ id: evXId }) }
    );
    expect(rejoinConfirmed.status).toBe(201);
    const blocksAfterRejoin = await (
      await busyBlocksGet(
        new Request('http://localhost:3000/api/me/busy-blocks', { headers: { cookie: m1Cookie } })
      )
    ).json();
    expect(
      blocksAfterRejoin.busyBlocks.some(
        (b: { source?: string; eventId?: string }) =>
          b.source === 'confirmedEvent' && b.eventId === evXId
      )
    ).toBe(true);
  });

  it('auto-assigns Account Color on Discord login, backfills null users, ignores submitted color overrides, and propagates updates across all events', async () => {
    const repo = await getRepo();
    const peerColor = PRESET_COLORS[0];
    await repo.upsertUser({
      id: 'peer-guild-member',
      username: 'peer1',
      global_name: 'Peer One',
      avatar_url: null,
      default_color: peerColor,
      guilds_json: JSON.stringify([{ id: 'guild-color-test', name: 'Color Guild', icon: null, permissions: '0' }]),
      updated_at: Date.now(),
    });

    // 1. Discord OAuth login assigns a non-null default_color avoiding shared-guild peers
    process.env.DISCORD_CLIENT_ID = 'client-color';
    process.env.DISCORD_CLIENT_SECRET = 'secret-color';
    process.env.DISCORD_REDIRECT_URI = 'http://localhost:3000/api/auth/discord/callback';
    delete process.env.DISCORD_ALLOWED_GUILD_IDS;

    const startRes = await discordStartGet(new Request('http://localhost:3000/api/auth/discord?next=/'));
    const oauthState = new URL(startRes.headers.get('location')!).searchParams.get('state')!;
    const oauthStateCookie = extractCookiePair(startRes, OAUTH_STATE_COOKIE_NAME)!;

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://discord.com/api/oauth2/token') {
        return new Response(JSON.stringify({ access_token: 'tok-color' }), { status: 200 });
      }
      if (url === 'https://discord.com/api/users/@me') {
        return new Response(
          JSON.stringify({
            id: 'discord-color-user',
            username: 'color_user',
            global_name: 'Color User',
            avatar: null,
          }),
          { status: 200 }
        );
      }
      if (url === 'https://discord.com/api/users/@me/guilds') {
        return new Response(
          JSON.stringify([{ id: 'guild-color-test', name: 'Color Guild', icon: null, permissions: '8' }]),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    let userCookie = '';
    let assignedColor = '';
    try {
      const cbRes = await discordCallbackGet(
        new Request(`http://localhost:3000/api/auth/discord/callback?code=c1&state=${oauthState}`, {
          headers: { cookie: oauthStateCookie },
        })
      );
      expect(cbRes.status).toBe(307);
      userCookie = extractCookiePair(cbRes, SESSION_COOKIE_NAME)!;
      expect(userCookie).toBeTruthy();

      const meRes = await authMeGet(
        new Request('http://localhost:3000/api/auth/me', { headers: { cookie: userCookie } })
      );
      expect(meRes.status).toBe(200);
      const meJson = await meRes.json();
      assignedColor = meJson.user.defaultColor;
      expect(assignedColor).toMatch(/^#[0-9a-f]{6}$/);
      expect(assignedColor).not.toBe(peerColor);

      // Re-login preserves existing custom default_color
      await authMePatch(
        jsonRequest('http://localhost:3000/api/auth/me', 'PATCH', { defaultColor: '#f43f5e' }, userCookie)
      );
      const start2 = await discordStartGet(new Request('http://localhost:3000/api/auth/discord?next=/'));
      const state2 = new URL(start2.headers.get('location')!).searchParams.get('state')!;
      const cookie2 = extractCookiePair(start2, OAUTH_STATE_COOKIE_NAME)!;
      await discordCallbackGet(
        new Request(`http://localhost:3000/api/auth/discord/callback?code=c2&state=${state2}`, {
          headers: { cookie: cookie2 },
        })
      );
      const meAfterRelogin = await (
        await authMeGet(new Request('http://localhost:3000/api/auth/me', { headers: { cookie: userCookie } }))
      ).json();
      expect(meAfterRelogin.user.defaultColor).toBe('#f43f5e');
    } finally {
      globalThis.fetch = originalFetch;
    }

    // 2. GET /api/auth/me backfills an existing user whose default_color is null
    await repo.upsertUser({
      id: 'legacy-null-color-user',
      username: 'legacy_null',
      global_name: 'Legacy Null',
      avatar_url: null,
      default_color: null,
      guilds_json: JSON.stringify([{ id: 'guild-color-test', name: 'Color Guild', icon: null, permissions: '0' }]),
      updated_at: Date.now(),
    });
    const legacySession = createSessionCookieValue({ userId: 'legacy-null-color-user', guilds: [] });
    const legacyMeRes = await authMeGet(
      new Request('http://localhost:3000/api/auth/me', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(legacySession)}` },
      })
    );
    expect(legacyMeRes.status).toBe(200);
    const legacyMeJson = await legacyMeRes.json();
    expect(legacyMeJson.user.defaultColor).toMatch(/^#[0-9a-f]{6}$/);
    expect((await repo.getUserById('legacy-null-color-user'))?.default_color).toBe(
      legacyMeJson.user.defaultColor
    );

    // 3. POST /api/events and POST /api/events/[id]/participants force Account Color for signed-in users
    const createOwnRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Account Color Host Event',
          hostColor: '#000000',
          mode: 'dateOnly',
          searchStart: '2026-12-10',
          searchEnd: '2026-12-12',
          durationMode: 'fixed',
          durationValue: 1,
        },
        userCookie
      )
    );
    expect(createOwnRes.status).toBe(201);
    const ownEvent = await createOwnRes.json();
    const ownState = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${ownEvent.eventId}`, {
          headers: { cookie: userCookie },
        }),
        { params: Promise.resolve({ id: ownEvent.eventId }) }
      )
    ).json();
    expect(ownState.participants[0].color).toBe('#f43f5e');

    // Host (dev persona) creates a second event, confirms it, and user joins (passing bogus color)
    const hostLogin = await devLoginPost(
      jsonRequest('http://localhost:3000/api/auth/dev-login', 'POST', { persona: 'host' })
    );
    const hostCookie = extractCookiePair(hostLogin, SESSION_COOKIE_NAME)!;
    const secondEvRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Confirmed Propagation Target',
          mode: 'dateOnly',
          searchStart: '2026-12-20',
          searchEnd: '2026-12-22',
          durationMode: 'fixed',
          durationValue: 1,
        },
        hostCookie
      )
    );
    const secondEv = await secondEvRes.json();

    const joinRes = await participantsPost(
      jsonRequest(
        `http://localhost:3000/api/events/${secondEv.eventId}/participants`,
        'POST',
        { color: '#111111' },
        userCookie
      ),
      { params: Promise.resolve({ id: secondEv.eventId }) }
    );
    expect(joinRes.status).toBe(201);
    const joinedState = (await joinRes.json()).state;
    const joinedMe = joinedState.participants.find(
      (p: { discordUserId: string | null }) => p.discordUserId === 'discord-color-user'
    );
    expect(joinedMe.color).toBe('#f43f5e');

    await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${secondEv.eventId}/confirm`,
        'POST',
        { keys: ['2026-12-21'] },
        hostCookie
      ),
      { params: Promise.resolve({ id: secondEv.eventId }) }
    );

    // 4. PATCH /api/auth/me updates Account Color and propagates to both polling and confirmed events
    const patchRes = await authMePatch(
      jsonRequest('http://localhost:3000/api/auth/me', 'PATCH', { defaultColor: '#22D3EE' }, userCookie)
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).user.defaultColor).toBe('#22d3ee');

    const ownAfterPatch = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${ownEvent.eventId}`, {
          headers: { cookie: userCookie },
        }),
        { params: Promise.resolve({ id: ownEvent.eventId }) }
      )
    ).json();
    expect(ownAfterPatch.participants[0].color).toBe('#22d3ee');

    const confirmedAfterPatch = await (
      await eventGet(
        new Request(`http://localhost:3000/api/events/${secondEv.eventId}`, {
          headers: { cookie: userCookie },
        }),
        { params: Promise.resolve({ id: secondEv.eventId }) }
      )
    ).json();
    const confirmedMe = confirmedAfterPatch.participants.find(
      (p: { discordUserId: string | null }) => p.discordUserId === 'discord-color-user'
    );
    expect(confirmedMe.color).toBe('#22d3ee');
  });

  it('propagates Account Routine exception adds/removals to active polling events while preserving per-slot and confirmed snapshots', async () => {
    const { POST: dayFreePost } = await import('@/app/api/me/day-free/route');
    const repo = await getRepo();

    await repo.upsertUser({
      id: 'routine-exc-user',
      username: 'exc_tester',
      global_name: 'Exception Tester',
      avatar_url: null,
      default_color: '#3b82f6',
      guilds_json: JSON.stringify([{ id: 'guild-exc', name: 'Exc Guild', icon: null, permissions: '0' }]),
      updated_at: Date.now(),
    });
    const sessionVal = createSessionCookieValue({
      userId: 'routine-exc-user',
      guilds: [{ id: 'guild-exc', name: 'Exc Guild', icon: null, permissions: '0' }],
    });
    const userCookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionVal)}`;

    // 1. Save Account Routine "Work" (Mon-Fri 09:00-18:00)
    const initPut = await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              id: 'ur-work-exc',
              label: 'Work',
              days: [0, 1, 2, 3, 4],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: [],
            },
          ],
        },
        userCookie
      )
    );
    expect(initPut.status).toBe(200);

    // Create timeSlot polling event, dateOnly polling event, and confirmed dateOnly event
    const tsEv = await (
      await eventsPost(
        jsonRequest(
          'http://localhost:3000/api/events',
          'POST',
          {
            title: 'Polling TimeSlot',
            mode: 'timeSlot',
            searchStart: '2026-12-21',
            searchEnd: '2026-12-26',
            dayStartMin: 540,
            dayEndMin: 1080,
            durationMode: 'fixed',
            durationValue: 2,
          },
          userCookie
        )
      )
    ).json();

    const doEv = await (
      await eventsPost(
        jsonRequest(
          'http://localhost:3000/api/events',
          'POST',
          {
            title: 'Polling DateOnly',
            mode: 'dateOnly',
            searchStart: '2026-12-21',
            searchEnd: '2026-12-26',
            durationMode: 'fixed',
            durationValue: 1,
          },
          userCookie
        )
      )
    ).json();

    const confEv = await (
      await eventsPost(
        jsonRequest(
          'http://localhost:3000/api/events',
          'POST',
          {
            title: 'Confirmed Frozen',
            mode: 'dateOnly',
            searchStart: '2026-12-21',
            searchEnd: '2026-12-26',
            durationMode: 'fixed',
            durationValue: 1,
          },
          userCookie
        )
      )
    ).json();

    await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${confEv.eventId}/confirm`,
        'POST',
        { keys: ['2026-12-26'] },
        userCookie
      ),
      { params: Promise.resolve({ id: confEv.eventId }) }
    );

    const fetchEvent = async (evId: string) =>
      (
        await eventGet(
          new Request(`http://localhost:3000/api/events/${evId}`, {
            headers: { cookie: userCookie },
          }),
          { params: Promise.resolve({ id: evId }) }
        )
      ).json();

    // 2. Add per-slot exception on timeSlot polling event and event-local date exception on dateOnly polling event
    const tsInitial = await fetchEvent(tsEv.eventId);
    const tsRule = tsInitial.participants[0].recurringRules[0];
    const patchTs = await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${tsEv.eventId}/participants/${tsEv.participantId}`,
        'PATCH',
        {
          recurringRules: [{ ...tsRule, exceptions: ['2026-12-23|540'] }],
        },
        userCookie
      ),
      { params: Promise.resolve({ id: tsEv.eventId, pid: tsEv.participantId }) }
    );
    expect(patchTs.status).toBe(200);

    const doInitial = await fetchEvent(doEv.eventId);
    const doRule = doInitial.participants[0].recurringRules[0];
    const patchDo = await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${doEv.eventId}/participants/${doEv.participantId}`,
        'PATCH',
        {
          recurringRules: [{ ...doRule, exceptions: ['2026-12-22'] }],
        },
        userCookie
      ),
      { params: Promise.resolve({ id: doEv.eventId, pid: doEv.participantId }) }
    );
    expect(patchDo.status).toBe(200);

    // 3. PUT /api/me/routines adds '2026-12-25' -> propagates to both polling events, keeps per-slot & event-local, confirmed stays frozen
    const addRes = await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              id: 'ur-work-exc',
              label: 'Work',
              days: [0, 1, 2, 3, 4],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: ['2026-12-25'],
            },
          ],
        },
        userCookie
      )
    );
    expect(addRes.status).toBe(200);

    const meRoutinesAfterAdd = await (
      await routinesGet(new Request('http://localhost:3000/api/me/routines', { headers: { cookie: userCookie } }))
    ).json();
    expect(meRoutinesAfterAdd.routines[0].exceptions).toEqual(['2026-12-25']);

    const tsAfterAdd = await fetchEvent(tsEv.eventId);
    expect([...tsAfterAdd.participants[0].recurringRules[0].exceptions].sort()).toEqual([
      '2026-12-23|540',
      '2026-12-25',
    ]);

    const doAfterAdd = await fetchEvent(doEv.eventId);
    expect([...doAfterAdd.participants[0].recurringRules[0].exceptions].sort()).toEqual([
      '2026-12-22',
      '2026-12-25',
    ]);

    const confAfterAdd = await fetchEvent(confEv.eventId);
    expect(confAfterAdd.participants[0].recurringRules[0].exceptions).toEqual([]);

    // 4. PUT /api/me/routines removes '2026-12-25' -> removes from Account and polling events while keeping '2026-12-23|540' and '2026-12-22'
    const removeRes = await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              id: 'ur-work-exc',
              label: 'Work',
              days: [0, 1, 2, 3, 4],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: [],
            },
          ],
        },
        userCookie
      )
    );
    expect(removeRes.status).toBe(200);

    const meRoutinesAfterRemove = await (
      await routinesGet(new Request('http://localhost:3000/api/me/routines', { headers: { cookie: userCookie } }))
    ).json();
    expect(meRoutinesAfterRemove.routines[0].exceptions).toEqual([]);

    const tsAfterRemove = await fetchEvent(tsEv.eventId);
    expect(tsAfterRemove.participants[0].recurringRules[0].exceptions).toEqual(['2026-12-23|540']);

    const doAfterRemove = await fetchEvent(doEv.eventId);
    expect(doAfterRemove.participants[0].recurringRules[0].exceptions).toEqual(['2026-12-22']);

    // 5. POST /api/me/day-free for '2026-12-24' (Thu) -> adds to Account and propagates to polling events, confirmed stays frozen
    const dayFreeRes = await dayFreePost(
      jsonRequest('http://localhost:3000/api/me/day-free', 'POST', { date: '2026-12-24' }, userCookie)
    );
    expect(dayFreeRes.status).toBe(200);
    expect((await dayFreeRes.json()).exemptedRoutinesCount).toBe(1);

    const meRoutinesAfterDayFree = await (
      await routinesGet(new Request('http://localhost:3000/api/me/routines', { headers: { cookie: userCookie } }))
    ).json();
    expect(meRoutinesAfterDayFree.routines[0].exceptions).toContain('2026-12-24');

    const tsAfterDayFree = await fetchEvent(tsEv.eventId);
    expect([...tsAfterDayFree.participants[0].recurringRules[0].exceptions].sort()).toEqual([
      '2026-12-23|540',
      '2026-12-24',
    ]);

    const doAfterDayFree = await fetchEvent(doEv.eventId);
    expect([...doAfterDayFree.participants[0].recurringRules[0].exceptions].sort()).toEqual([
      '2026-12-22',
      '2026-12-24',
    ]);

    const confAfterDayFree = await fetchEvent(confEv.eventId);
    expect(confAfterDayFree.participants[0].recurringRules[0].exceptions).toEqual([]);

    // 6. Removing '2026-12-24' inside the polling event persists without read-time resurrection
    const tsRuleBeforeClear = tsAfterDayFree.participants[0].recurringRules[0];
    const patchClearRes = await participantPatch(
      jsonRequest(
        `http://localhost:3000/api/events/${tsEv.eventId}/participants/${tsEv.participantId}`,
        'PATCH',
        {
          recurringRules: [{ ...tsRuleBeforeClear, exceptions: ['2026-12-23|540'] }],
        },
        userCookie
      ),
      { params: Promise.resolve({ id: tsEv.eventId, pid: tsEv.participantId }) }
    );
    expect(patchClearRes.status).toBe(200);

    const tsAfterEventClear = await fetchEvent(tsEv.eventId);
    expect(tsAfterEventClear.participants[0].recurringRules[0].exceptions).toEqual(['2026-12-23|540']);
  });

  it('persists routine startDate/endDate, validates invalid ranges, and propagates updates to polling events', async () => {
    const repo = await getRepo();
    await repo.upsertUser({
      id: 'user-period',
      username: 'period_tester',
      global_name: 'Period Tester',
      avatar_url: null,
      default_color: '#3b82f6',
      guilds_json: JSON.stringify([{ id: 'guild-period', name: 'Period Guild', icon: null, permissions: '0' }]),
      updated_at: Date.now(),
    });
    const sessionVal = createSessionCookieValue({
      userId: 'user-period',
      guilds: [{ id: 'guild-period', name: 'Period Guild', icon: null, permissions: '0' }],
    });
    const userCookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionVal)}`;

    // Invalid range (endDate < startDate) -> 400 INVALID_ROUTINE_DATE_RANGE
    const invalidRes = await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              id: 'ur-period-bad',
              label: 'Invalid',
              days: [0, 1],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: [],
              startDate: '2026-12-20',
              endDate: '2026-12-10',
            },
          ],
        },
        userCookie
      )
    );
    expect(invalidRes.status).toBe(400);
    expect((await invalidRes.json()).error).toBe('INVALID_ROUTINE_DATE_RANGE');

    // Save routine with effective period 2026-12-07 .. 2026-12-20
    const saveRes = await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              id: 'ur-period-1',
              label: 'Winter Shift',
              days: [0, 2, 4],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: [],
              startDate: '2026-12-07',
              endDate: '2026-12-20',
            },
          ],
        },
        userCookie
      )
    );
    expect(saveRes.status).toBe(200);
    const savedBody = await saveRes.json();
    expect(savedBody.routines[0].startDate).toBe('2026-12-07');
    expect(savedBody.routines[0].endDate).toBe('2026-12-20');

    // Create a polling event and a confirmed event -> both copy startDate/endDate on snapshot
    const pollRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Polling Period Event',
          hostName: 'Alex',
          mode: 'timeSlot',
          searchStart: '2026-12-14',
          searchEnd: '2026-12-23',
          dayStartMin: 540,
          dayEndMin: 1200,
          durationMode: 'fixed',
          durationValue: 2,
        },
        userCookie
      )
    );
    expect(pollRes.status).toBe(201);
    const pollEv = await pollRes.json();

    const confRes = await eventsPost(
      jsonRequest(
        'http://localhost:3000/api/events',
        'POST',
        {
          title: 'Confirmed Period Event',
          hostName: 'Alex',
          mode: 'dateOnly',
          searchStart: '2026-12-14',
          searchEnd: '2026-12-23',
          dayStartMin: 540,
          dayEndMin: 1200,
          durationMode: 'fixed',
          durationValue: 1,
        },
        userCookie
      )
    );
    expect(confRes.status).toBe(201);
    const confEv = await confRes.json();
    await confirmPost(
      jsonRequest(
        `http://localhost:3000/api/events/${confEv.eventId}/confirm`,
        'POST',
        { keys: ['2026-12-15'] },
        userCookie
      ),
      { params: Promise.resolve({ id: confEv.eventId }) }
    );

    const fetchEvent = async (id: string) => {
      const res = await eventGet(
        new Request(`http://localhost:3000/api/events/${id}`, { headers: { cookie: userCookie } }),
        { params: Promise.resolve({ id }) }
      );
      expect(res.status).toBe(200);
      return res.json();
    };

    const pollInitial = await fetchEvent(pollEv.eventId);
    expect(pollInitial.participants[0].recurringRules[0].startDate).toBe('2026-12-07');
    expect(pollInitial.participants[0].recurringRules[0].endDate).toBe('2026-12-20');

    // Update routine period in Account -> polling event updates, confirmed stays frozen
    const updateRes = await routinesPut(
      jsonRequest(
        'http://localhost:3000/api/me/routines',
        'PUT',
        {
          routines: [
            {
              id: 'ur-period-1',
              label: 'Winter Shift',
              days: [0, 2, 4],
              startMin: 540,
              endMin: 1080,
              isPublicLabel: true,
              enabled: true,
              exceptions: [],
              startDate: '2026-12-14',
              endDate: '2026-12-31',
            },
          ],
        },
        userCookie
      )
    );
    expect(updateRes.status).toBe(200);

    const pollUpdated = await fetchEvent(pollEv.eventId);
    expect(pollUpdated.participants[0].recurringRules[0].startDate).toBe('2026-12-14');
    expect(pollUpdated.participants[0].recurringRules[0].endDate).toBe('2026-12-31');

    const confAfter = await fetchEvent(confEv.eventId);
    expect(confAfter.participants[0].recurringRules[0].startDate).toBe('2026-12-07');
    expect(confAfter.participants[0].recurringRules[0].endDate).toBe('2026-12-20');
  });

  it('returns takenColors, auto-heals duplicate colors, and blocks duplicate Account Color saves with 409', async () => {
    const repo = await getRepo();
    const guildJson = JSON.stringify([
      { id: 'guild-unique-color', name: 'Unique Guild', icon: null, permissions: '0' },
    ]);

    await repo.upsertUser({
      id: 'uc-early',
      username: 'uc_early',
      global_name: 'Early User',
      avatar_url: null,
      default_color: '#3b82f6',
      guilds_json: guildJson,
      created_at: 10_000,
      updated_at: 10_000,
    });
    await repo.upsertUser({
      id: 'uc-late',
      username: 'uc_late',
      global_name: 'Late User',
      avatar_url: null,
      default_color: '#3b82f6',
      guilds_json: guildJson,
      created_at: 20_000,
      updated_at: 20_000,
    });

    const lateSession = createSessionCookieValue({
      userId: 'uc-late',
      guilds: [{ id: 'guild-unique-color', name: 'Unique Guild', icon: null, permissions: '0' }],
    });
    const lateCookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(lateSession)}`;

    // GET /api/auth/me heals uc-late's duplicate color and returns uc-early's color in takenColors
    const meRes = await authMeGet(
      new Request('http://localhost:3000/api/auth/me', { headers: { cookie: lateCookie } })
    );
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.user.defaultColor).not.toBe('#3b82f6');
    expect(meJson.takenColors).toContain('#3b82f6');
    expect(meJson.takenColors).not.toContain(meJson.user.defaultColor);

    // PATCH /api/auth/me rejects selecting uc-early's taken color with 409 COLOR_ALREADY_TAKEN
    const conflictRes = await authMePatch(
      jsonRequest(
        'http://localhost:3000/api/auth/me',
        'PATCH',
        { defaultColor: '#3B82F6' },
        lateCookie
      )
    );
    expect(conflictRes.status).toBe(409);
    expect((await conflictRes.json()).error).toBe('COLOR_ALREADY_TAKEN');

    // Re-saving own color or choosing an unused custom hex succeeds
    const customOkRes = await authMePatch(
      jsonRequest(
        'http://localhost:3000/api/auth/me',
        'PATCH',
        { defaultColor: '#123456' },
        lateCookie
      )
    );
    expect(customOkRes.status).toBe(200);
    expect((await customOkRes.json()).user.defaultColor).toBe('#123456');
  });

  it('authenticates Discord Activity sessions via code exchange, enforces guild allowlist, and accepts Bearer tokens', async () => {
    process.env.DISCORD_CLIENT_ID = 'act-client-id';
    process.env.DISCORD_CLIENT_SECRET = 'act-client-secret';
    process.env.DISCORD_ALLOWED_GUILD_IDS = 'guild-act-allowed';

    const originalFetch = globalThis.fetch;
    let mockGuilds = [{ id: 'guild-other', name: 'Other', icon: null, permissions: '0' }];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://discord.com/api/oauth2/token') {
        return new Response(JSON.stringify({ access_token: 'act-access-tok' }), { status: 200 });
      }
      if (url === 'https://discord.com/api/users/@me') {
        return new Response(
          JSON.stringify({
            id: 'act-user-1',
            username: 'activity_player',
            global_name: 'Activity Player',
            avatar: null,
          }),
          { status: 200 }
        );
      }
      if (url === 'https://discord.com/api/users/@me/guilds') {
        return new Response(JSON.stringify(mockGuilds), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      // Blocked when user is not in DISCORD_ALLOWED_GUILD_IDS
      const blockedRes = await activityAuthPost(
        jsonRequest('http://localhost:3000/api/auth/discord/activity', 'POST', { code: 'bad-guild' })
      );
      expect(blockedRes.status).toBe(403);
      expect((await blockedRes.json()).error).toBe('GUILD_RESTRICTED');

      // Allowed guild succeeds and returns Bearer sessionToken + unique Account Color
      mockGuilds = [{ id: 'guild-act-allowed', name: 'Main Squad', icon: null, permissions: '8' }];
      const okRes = await activityAuthPost(
        jsonRequest('http://localhost:3000/api/auth/discord/activity', 'POST', { code: 'good-code' })
      );
      expect(okRes.status).toBe(200);
      const okJson = await okRes.json();
      expect(okJson.accessToken).toBe('act-access-tok');
      expect(typeof okJson.sessionToken).toBe('string');
      expect(okJson.user.id).toBe('act-user-1');
      expect(okJson.user.defaultColor).toMatch(/^#[0-9a-f]{6}$/);
      expect(okJson.guilds).toEqual([
        { id: 'guild-act-allowed', name: 'Main Squad', icon: null, permissions: '8' },
      ]);

      // Follow-up API request authenticates using Authorization: Bearer without cookies
      const bearerMeRes = await authMeGet(
        new Request('http://localhost:3000/api/auth/me', {
          headers: { authorization: `Bearer ${okJson.sessionToken}` },
        })
      );
      expect(bearerMeRes.status).toBe(200);
      const bearerMeJson = await bearerMeRes.json();
      expect(bearerMeJson.user.id).toBe('act-user-1');
      expect(bearerMeJson.discordClientId).toBe('act-client-id');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
