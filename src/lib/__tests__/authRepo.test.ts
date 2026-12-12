import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { PRESET_COLORS, assignInitialAccountColor, pickUniqueAccountColor } from '@/lib/colors';
import {
  SESSION_COOKIE_NAME,
  createSessionCookieValue,
  getSessionFromRequest,
  isDevAuthEnabled,
  isDiscordOAuthConfigured,
  isGuildAllowedByApp,
  parseSessionCookieValue,
} from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { ServiceError } from '@/lib/server/errors';
import { isSupabaseConfigured, reconcilePeerAccountColors } from '@/lib/server/eventService';
import { getSqliteRepo } from '@/lib/server/sqliteRepo';
import { getSupabaseRepo } from '@/lib/server/supabaseRepo';

describe('Auth Session & Config Helpers', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('signs and verifies session cookies and rejects tampered or expired payloads', () => {
    process.env.SESSION_SECRET = 'test-secret-key';
    const cookieVal = createSessionCookieValue({
      userId: 'discord-123',
      guilds: [{ id: 'g1', name: 'Guild One', icon: null, permissions: '8' }],
    });

    const parsed = parseSessionCookieValue(cookieVal);
    expect(parsed).not.toBeNull();
    expect(parsed?.userId).toBe('discord-123');
    expect(parsed?.guilds).toEqual([{ id: 'g1', name: 'Guild One', icon: null, permissions: '8' }]);

    const req = new Request('http://localhost/api/auth/me', {
      headers: {
        cookie: `foo=bar; ${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieVal)}`,
      },
    });
    expect(getSessionFromRequest(req)?.userId).toBe('discord-123');

    // Authorization: Bearer fallback authenticates Activity requests without cookies
    const bearerReq = new Request('http://localhost/api/auth/me', {
      headers: {
        authorization: `Bearer ${cookieVal}`,
      },
    });
    expect(getSessionFromRequest(bearerReq)?.userId).toBe('discord-123');

    // Rejects tampered or expired Bearer tokens
    const [bEnc, bSig] = cookieVal.split('.');
    expect(
      getSessionFromRequest(
        new Request('http://localhost/api/auth/me', {
          headers: { authorization: `Bearer ${bEnc.slice(0, -1)}X.${bSig}` },
        })
      )
    ).toBeNull();

    // Tampered payload
    const [enc, sig] = cookieVal.split('.');
    const tampered = `${enc.slice(0, -1)}X.${sig}`;
    expect(parseSessionCookieValue(tampered)).toBeNull();

    // Expired payload
    const expiredVal = createSessionCookieValue({
      userId: 'discord-123',
      guilds: [],
      exp: Date.now() - 1000,
    });
    expect(parseSessionCookieValue(expiredVal)).toBeNull();
  });

  it('throws in production when SESSION_SECRET is unset', () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    expect(() => createSessionCookieValue({ userId: 'u1', guilds: [] })).toThrow(/SESSION_SECRET/);
  });

  it('checks Discord OAuth, dev auth, and allowed guild IDs accurately', () => {
    delete process.env.DISCORD_CLIENT_ID;
    delete process.env.DISCORD_CLIENT_SECRET;
    delete process.env.ENABLE_DEV_AUTH;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';

    expect(isDiscordOAuthConfigured()).toBe(false);
    expect(isDevAuthEnabled()).toBe(true);

    process.env.DISCORD_CLIENT_ID = 'cid';
    process.env.DISCORD_CLIENT_SECRET = 'csec';
    expect(isDiscordOAuthConfigured()).toBe(true);
    expect(isDevAuthEnabled()).toBe(false);

    process.env.ENABLE_DEV_AUTH = 'true';
    expect(isDevAuthEnabled()).toBe(true);

    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    expect(isDevAuthEnabled()).toBe(false);

    delete process.env.DISCORD_ALLOWED_GUILD_IDS;
    expect(isGuildAllowedByApp(['g1'])).toBe(true);

    process.env.DISCORD_ALLOWED_GUILD_IDS = 'g2, g3';
    expect(isGuildAllowedByApp(['g1'])).toBe(false);
    expect(isGuildAllowedByApp(['g1', 'g3'])).toBe(true);
  });

  it('recognizes both modern publishable/secret and legacy Supabase env pairs', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(isSupabaseConfigured()).toBe(false);

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
    expect(isSupabaseConfigured()).toBe(true);

    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    expect(isSupabaseConfigured()).toBe(true);

    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'legacy_service_role_jwt';
    expect(isSupabaseConfigured()).toBe(true);
  });
});

describe('SQLite Migration & Auth Repository Methods', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncslot-auth-repo-'));
  const tempDb = path.join(tempDir, 'legacy.db');
  const prevDbPath = process.env.EVENTS_DB_PATH;

  afterAll(() => {
    if (prevDbPath === undefined) delete process.env.EVENTS_DB_PATH;
    else process.env.EVENTS_DB_PATH = prevDbPath;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it('migrates legacy SQLite DBs idempotently and supports users, routines, and event queries', async () => {
    // Create legacy database without Milestone 2 columns or tables
    const legacy = new DatabaseSync(tempDb);
    legacy.exec(`
      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        host_token_hash TEXT NOT NULL,
        host_participant_id TEXT NOT NULL,
        title TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'polling',
        search_start TEXT NOT NULL,
        search_end TEXT NOT NULL,
        day_start_min INTEGER NOT NULL DEFAULT 540,
        day_end_min INTEGER NOT NULL DEFAULT 1320,
        duration_mode TEXT NOT NULL DEFAULT 'fixed',
        duration_value INTEGER NOT NULL DEFAULT 1,
        location TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        deadline TEXT,
        view_mode_override TEXT,
        confirmed_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE participants (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        required_by_host INTEGER NOT NULL DEFAULT 0,
        pin_hash TEXT,
        edit_tokens_json TEXT NOT NULL DEFAULT '[]',
        manual_busy_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
    `);
    legacy.close();

    process.env.EVENTS_DB_PATH = tempDb;
    const db = getDb();
    const eventCols = (db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>).map((c) => c.name);
    expect(eventCols).toEqual(
      expect.arrayContaining([
        'host_user_id',
        'discord_guild_id',
        'discord_guild_name',
        'restrict_to_guild',
        'discord_channel_id',
        'discord_announcement_message_id',
        'discord_scheduled_event_id',
        'discord_event_url',
      ])
    );
    const partCols = (db.prepare('PRAGMA table_info(participants)').all() as Array<{ name: string }>).map(
      (c) => c.name
    );
    expect(partCols).toEqual(expect.arrayContaining(['discord_user_id', 'avatar_url']));

    const repo = getSqliteRepo();
    const u1 = await repo.upsertUser({
      id: 'du-1',
      username: 'alice',
      global_name: 'Alice',
      avatar_url: 'https://cdn.example/a.png',
      default_color: '#0f766e',
      created_at: 100,
      updated_at: 100,
    });
    expect(u1.default_color).toBe('#0f766e');

    // Re-login without default_color preserves existing default_color and created_at
    const u1Updated = await repo.upsertUser({
      id: 'du-1',
      username: 'alice_new',
      global_name: 'Alice N',
      avatar_url: null,
      updated_at: 200,
    });
    expect(u1Updated.username).toBe('alice_new');
    expect(u1Updated.default_color).toBe('#0f766e');
    expect(u1Updated.created_at).toBe(100);

    await repo.updateUserDefaultColor('du-1', '#3b82f6', 300);
    expect((await repo.getUserById('du-1'))?.default_color).toBe('#3b82f6');

    await repo.replaceUserRoutines('du-1', [
      {
        id: 'ur-1',
        user_id: 'du-1',
        label: 'Work',
        days_json: '[0,1,2]',
        start_min: 540,
        end_min: 1020,
        is_public_label: 1,
        enabled: 1,
        created_at: 1000,
      },
    ]);
    const routines = await repo.getUserRoutines('du-1');
    expect(routines).toHaveLength(1);
    expect(routines[0].label).toBe('Work');

    // Hosted event, guild event, joined event, unrelated event
    await repo.insertEventAndHost(
      {
        id: 'ev-hosted',
        host_token_hash: 'h1',
        host_participant_id: 'p-host-1',
        host_user_id: 'du-1',
        discord_guild_id: null,
        discord_guild_name: null,
        restrict_to_guild: 0,
        discord_channel_id: null,
        discord_announcement_message_id: null,
        discord_scheduled_event_id: null,
        discord_event_url: null,
        title: 'Hosted',
        mode: 'dateOnly',
        status: 'polling',
        search_start: '2026-06-01',
        search_end: '2026-06-05',
        day_start_min: 540,
        day_end_min: 1320,
        duration_mode: 'fixed',
        duration_value: 1,
        location: '',
        description: '',
        deadline: null,
        view_mode_override: null,
        confirmed_json: null,
        created_at: 10,
        updated_at: 100,
      },
      {
        id: 'p-host-1',
        event_id: 'ev-hosted',
        name: 'Alice',
        color: '#3b82f6',
        status: 'pending',
        required_by_host: 1,
        pin_hash: null,
        edit_tokens_json: '[]',
        manual_busy_json: '[]',
        discord_user_id: 'du-1',
        avatar_url: null,
        created_at: 10,
      }
    );

    await repo.insertEventAndHost(
      {
        id: 'ev-guild',
        host_token_hash: 'h2',
        host_participant_id: 'p-host-2',
        host_user_id: 'du-other',
        discord_guild_id: 'guild-42',
        discord_guild_name: 'Squad',
        restrict_to_guild: 1,
        discord_channel_id: null,
        discord_announcement_message_id: null,
        discord_scheduled_event_id: null,
        discord_event_url: null,
        title: 'Guild Event',
        mode: 'dateOnly',
        status: 'polling',
        search_start: '2026-06-01',
        search_end: '2026-06-05',
        day_start_min: 540,
        day_end_min: 1320,
        duration_mode: 'fixed',
        duration_value: 1,
        location: '',
        description: '',
        deadline: null,
        view_mode_override: null,
        confirmed_json: null,
        created_at: 20,
        updated_at: 200,
      },
      {
        id: 'p-host-2',
        event_id: 'ev-guild',
        name: 'Bob',
        color: '#10b981',
        status: 'pending',
        required_by_host: 1,
        pin_hash: null,
        edit_tokens_json: '[]',
        manual_busy_json: '[]',
        discord_user_id: 'du-other',
        avatar_url: null,
        created_at: 20,
      }
    );

    await repo.insertEventAndHost(
      {
        id: 'ev-unrelated',
        host_token_hash: 'h3',
        host_participant_id: 'p-host-3',
        host_user_id: 'du-other',
        discord_guild_id: 'guild-999',
        discord_guild_name: 'Other',
        restrict_to_guild: 1,
        discord_channel_id: null,
        discord_announcement_message_id: null,
        discord_scheduled_event_id: null,
        discord_event_url: null,
        title: 'Unrelated',
        mode: 'dateOnly',
        status: 'polling',
        search_start: '2026-06-01',
        search_end: '2026-06-05',
        day_start_min: 540,
        day_end_min: 1320,
        duration_mode: 'fixed',
        duration_value: 1,
        location: '',
        description: '',
        deadline: null,
        view_mode_override: null,
        confirmed_json: null,
        created_at: 30,
        updated_at: 300,
      },
      {
        id: 'p-host-3',
        event_id: 'ev-unrelated',
        name: 'Cara',
        color: '#f59e0b',
        status: 'pending',
        required_by_host: 1,
        pin_hash: null,
        edit_tokens_json: '[]',
        manual_busy_json: '[]',
        discord_user_id: 'du-other',
        avatar_url: null,
        created_at: 30,
      }
    );

    expect((await repo.getParticipantByDiscordUser('ev-hosted', 'du-1'))?.id).toBe('p-host-1');
    expect(await repo.getParticipantByDiscordUser('ev-guild', 'du-1')).toBeUndefined();

    const userEvents = await repo.listEventsForUser('du-1', ['guild-42']);
    expect(userEvents.map((e) => e.id)).toEqual(['ev-guild', 'ev-hosted']);

    // Batch diff sync preserves untouched blocks and handles empty/partial updates cleanly
    await repo.syncUserBusyBlocksBatch('du-1', [], []);
    await repo.syncUserBusyBlocksBatch(
      'du-1',
      [],
      [
        {
          id: 'evsync:ev1:2026-12-10:540:600',
          user_id: 'du-1',
          date_start: '2026-12-10',
          date_end: '2026-12-10',
          start_min: 540,
          end_min: 600,
          label: '',
          is_public_label: 0,
          created_at: 1000,
        },
        {
          id: 'manual-keep',
          user_id: 'du-1',
          date_start: '2026-12-11',
          date_end: '2026-12-11',
          start_min: null,
          end_min: null,
          label: 'Trip',
          is_public_label: 1,
          created_at: 1001,
        },
      ]
    );
    await repo.syncUserBusyBlocksBatch(
      'du-1',
      ['evsync:ev1:2026-12-10:540:600'],
      [
        {
          id: 'evsync:ev1:2026-12-10:540:615',
          user_id: 'du-1',
          date_start: '2026-12-10',
          date_end: '2026-12-10',
          start_min: 540,
          end_min: 615,
          label: '',
          is_public_label: 0,
          created_at: 1002,
        },
      ]
    );
    const blocks = await repo.getUserBusyBlocks('du-1');
    expect(blocks.map((b) => b.id)).toEqual(['evsync:ev1:2026-12-10:540:615', 'manual-keep']);

    // assignInitialAccountColor avoids already-used peer colors and is deterministic per userId
    const usedByPeers = PRESET_COLORS.slice(0, PRESET_COLORS.length - 1);
    const lastUnused = PRESET_COLORS[PRESET_COLORS.length - 1];
    expect(assignInitialAccountColor('du-new-1', [...usedByPeers])).toBe(lastUnused);
    const cA = assignInitialAccountColor('du-tie-1', ['#3b82f6', '#10b981']);
    const cB = assignInitialAccountColor('du-tie-1', ['#3b82f6', '#10b981']);
    expect(cA).toBe(cB);
    expect(cA).not.toBe('#3b82f6');
    expect(cA).not.toBe('#10b981');

    // updateParticipantColorByDiscordUser updates participant colors across both polling & confirmed events
    await repo.insertEventAndHost(
      {
        id: 'ev-confirmed-color',
        host_token_hash: 'hc',
        host_participant_id: 'p-host-c',
        host_user_id: 'du-other',
        discord_guild_id: 'guild-42',
        discord_guild_name: 'Squad',
        restrict_to_guild: 1,
        discord_channel_id: null,
        discord_announcement_message_id: null,
        discord_scheduled_event_id: null,
        discord_event_url: null,
        title: 'Confirmed Color Event',
        mode: 'dateOnly',
        status: 'confirmed',
        search_start: '2026-06-01',
        search_end: '2026-06-05',
        day_start_min: 540,
        day_end_min: 1320,
        duration_mode: 'fixed',
        duration_value: 1,
        location: '',
        description: '',
        deadline: null,
        view_mode_override: null,
        confirmed_json: JSON.stringify({
          dateStart: '2026-06-02',
          dateEnd: '2026-06-02',
          startMin: null,
          endMin: null,
          keys: ['2026-06-02'],
          freeCount: 2,
          respondedCount: 2,
          busyNames: [],
        }),
        created_at: 40,
        updated_at: 400,
      },
      {
        id: 'p-host-c',
        event_id: 'ev-confirmed-color',
        name: 'Bob',
        color: '#10b981',
        status: 'responded',
        required_by_host: 1,
        pin_hash: null,
        edit_tokens_json: '[]',
        manual_busy_json: '[]',
        discord_user_id: 'du-other',
        avatar_url: null,
        created_at: 40,
      }
    );
    await repo.insertParticipant({
      id: 'p-du1-confirmed',
      event_id: 'ev-confirmed-color',
      name: 'Alice',
      color: '#3b82f6',
      status: 'responded',
      required_by_host: 0,
      pin_hash: null,
      edit_tokens_json: '[]',
      manual_busy_json: '[]',
      discord_user_id: 'du-1',
      avatar_url: null,
      created_at: 41,
    });

    const affected = await repo.updateParticipantColorByDiscordUser('du-1', '#22d3ee', 999);
    expect(affected.sort()).toEqual(['ev-confirmed-color', 'ev-hosted']);
    expect((await repo.getParticipantByDiscordUser('ev-hosted', 'du-1'))?.color).toBe('#22d3ee');
    expect((await repo.getParticipantByDiscordUser('ev-confirmed-color', 'du-1'))?.color).toBe('#22d3ee');
    expect((await repo.getParticipantByDiscordUser('ev-confirmed-color', 'du-other'))?.color).toBe('#10b981');

    // pickUniqueAccountColor generates non-colliding hex colors even when all 16 presets are taken
    const overflowColor = pickUniqueAccountColor('du-overflow-17', PRESET_COLORS);
    expect(overflowColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(PRESET_COLORS.map((c) => c.toLowerCase())).not.toContain(overflowColor);

    // reconcilePeerAccountColors keeps earliest user (created_at) and reassigns newer duplicate + propagates to events
    await repo.upsertUser({
      id: 'dup-early',
      username: 'dup_early',
      global_name: 'Dup Early',
      avatar_url: null,
      default_color: '#3b82f6',
      guilds_json: JSON.stringify([{ id: 'guild-reconcile', name: 'R', icon: null, permissions: '0' }]),
      created_at: 1000,
      updated_at: 1000,
    });
    await repo.upsertUser({
      id: 'dup-late',
      username: 'dup_late',
      global_name: 'Dup Late',
      avatar_url: null,
      default_color: '#3b82f6',
      guilds_json: JSON.stringify([{ id: 'guild-reconcile', name: 'R', icon: null, permissions: '0' }]),
      created_at: 2000,
      updated_at: 2000,
    });
    await repo.insertParticipant({
      id: 'p-dup-late',
      event_id: 'ev-confirmed-color',
      name: 'Dup Late',
      color: '#3b82f6',
      status: 'responded',
      required_by_host: 0,
      pin_hash: null,
      edit_tokens_json: '[]',
      manual_busy_json: '[]',
      discord_user_id: 'dup-late',
      avatar_url: null,
      created_at: 2000,
    });

    const rec1 = await reconcilePeerAccountColors(repo, 'dup-late', ['guild-reconcile']);
    const earlyAfter = rec1.users.find((u) => u.id === 'dup-early');
    const lateAfter = rec1.users.find((u) => u.id === 'dup-late');
    expect(earlyAfter?.default_color).toBe('#3b82f6');
    expect(lateAfter?.default_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(lateAfter?.default_color).not.toBe('#3b82f6');
    expect(rec1.takenByOthers).toContain('#3b82f6');
    expect(rec1.takenByOthers).not.toContain(lateAfter?.default_color);
    expect((await repo.getParticipantByDiscordUser('ev-confirmed-color', 'dup-late'))?.color).toBe(
      lateAfter?.default_color
    );

    // Idempotent on subsequent run
    const rec2 = await reconcilePeerAccountColors(repo, 'dup-late', ['guild-reconcile']);
    expect(rec2.users.find((u) => u.id === 'dup-late')?.default_color).toBe(lateAfter?.default_color);
  });
});

describe('SupabaseRepo Fail-Loud Routine Exceptions', () => {
  async function withMockSupabase(
    client: SupabaseClient,
    fn: () => Promise<void>
  ): Promise<void> {
    const origUrl = process.env.SUPABASE_URL;
    const origSecret = process.env.SUPABASE_SECRET_KEY;
    const origAdmin = globalThis.__supabaseAdmin;
    const origAdminKey = globalThis.__supabaseAdminKey;

    const testUrl = 'https://mock-supabase.test';
    const testSecret = 'mock-secret-key';
    process.env.SUPABASE_URL = testUrl;
    process.env.SUPABASE_SECRET_KEY = testSecret;
    globalThis.__supabaseAdminKey = `${testUrl}|${testSecret}`;
    globalThis.__supabaseAdmin = client;

    try {
      await fn();
    } finally {
      globalThis.__supabaseAdmin = origAdmin;
      globalThis.__supabaseAdminKey = origAdminKey;
      if (origUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = origUrl;
      if (origSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
      else process.env.SUPABASE_SECRET_KEY = origSecret;
    }
  }

  function createFakeSupabaseClient(opts: {
    preflightError?: { message: string } | null;
    insertErrors?: Array<{ message: string } | null>;
    selectRows?: Record<string, unknown>[];
  }) {
    let deleteCalls = 0;
    const insertPayloads: unknown[] = [];

    const client = {
      from(table: string) {
        if (table !== 'user_routines') {
          throw new Error(`Unexpected table: ${table}`);
        }
        return {
          select(columns: string) {
            if (columns.includes('exceptions_json')) {
              return {
                limit: async () => ({ data: [], error: opts.preflightError ?? null }),
              };
            }
            return {
              eq() {
                return {
                  order: async () => ({
                    data: opts.selectRows ?? [],
                    error: null,
                  }),
                };
              },
            };
          },
          delete() {
            deleteCalls += 1;
            return {
              eq: async () => ({ error: null }),
            };
          },
          insert: async (payload: unknown) => {
            insertPayloads.push(payload);
            const idx = insertPayloads.length - 1;
            const err = opts.insertErrors ? opts.insertErrors[idx] ?? null : null;
            return { error: err };
          },
        };
      },
    } as unknown as SupabaseClient;

    return {
      client,
      getDeleteCalls: () => deleteCalls,
      getInsertPayloads: () => insertPayloads,
    };
  }

  const sampleRoutine = {
    id: 'ur-sb-1',
    user_id: 'u-sb-1',
    label: 'Work',
    days_json: '[0,1,2]',
    start_min: 540,
    end_min: 1080,
    is_public_label: 1,
    enabled: 1,
    exceptions_json: '["2026-12-25"]',
    start_date: '2026-12-01',
    end_date: '2026-12-31',
    created_at: 1000,
  };

  it('aborts with SCHEMA_MISSING_COLUMN before deleting if pre-flight schema check fails', async () => {
    const fake = createFakeSupabaseClient({
      preflightError: { message: 'column user_routines.exceptions_json does not exist' },
    });

    await withMockSupabase(fake.client, async () => {
      await expect(
        getSupabaseRepo().replaceUserRoutines('u-sb-1', [sampleRoutine])
      ).rejects.toSatisfy(
        (err: unknown) => err instanceof ServiceError && err.status === 500 && err.code === 'SCHEMA_MISSING_COLUMN'
      );
      expect(fake.getDeleteCalls()).toBe(0);
      expect(fake.getInsertPayloads()).toHaveLength(0);
    });
  });

  it('rejects with SCHEMA_MISSING_COLUMN on insert failure without retrying stripped rows', async () => {
    const fake = createFakeSupabaseClient({
      preflightError: null,
      insertErrors: [
        { message: "Could not find the 'exceptions_json' column of 'user_routines' in the schema cache" },
      ],
    });

    await withMockSupabase(fake.client, async () => {
      await expect(
        getSupabaseRepo().replaceUserRoutines('u-sb-1', [sampleRoutine])
      ).rejects.toSatisfy(
        (err: unknown) => err instanceof ServiceError && err.status === 500 && err.code === 'SCHEMA_MISSING_COLUMN'
      );
      expect(fake.getDeleteCalls()).toBe(1);
      expect(fake.getInsertPayloads()).toHaveLength(1);
    });
  });

  it('persists and returns exceptions_json, start_date, and end_date verbatim when schema columns exist', async () => {
    const fake = createFakeSupabaseClient({
      preflightError: null,
      insertErrors: [null],
      selectRows: [sampleRoutine],
    });

    await withMockSupabase(fake.client, async () => {
      const saved = await getSupabaseRepo().replaceUserRoutines('u-sb-1', [sampleRoutine]);
      expect(fake.getDeleteCalls()).toBe(1);
      expect(fake.getInsertPayloads()).toHaveLength(1);
      const inserted = (fake.getInsertPayloads()[0] as Array<Record<string, unknown>>)[0];
      expect(inserted.exceptions_json).toBe('["2026-12-25"]');
      expect(inserted.start_date).toBe('2026-12-01');
      expect(inserted.end_date).toBe('2026-12-31');
      expect(saved).toHaveLength(1);
      expect(saved[0].exceptions_json).toBe('["2026-12-25"]');
      expect(saved[0].start_date).toBe('2026-12-01');
      expect(saved[0].end_date).toBe('2026-12-31');
    });
  });

  it('aborts with SCHEMA_MISSING_COLUMN when start_date column is missing on pre-flight check', async () => {
    const fake = createFakeSupabaseClient({
      preflightError: { message: 'column user_routines.start_date does not exist' },
    });

    await withMockSupabase(fake.client, async () => {
      await expect(
        getSupabaseRepo().replaceUserRoutines('u-sb-1', [sampleRoutine])
      ).rejects.toSatisfy(
        (err: unknown) => err instanceof ServiceError && err.status === 500 && err.code === 'SCHEMA_MISSING_COLUMN'
      );
      expect(fake.getDeleteCalls()).toBe(0);
      expect(fake.getInsertPayloads()).toHaveLength(0);
    });
  });
});
