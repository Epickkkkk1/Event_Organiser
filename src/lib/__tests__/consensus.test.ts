import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  computeConsensus,
  isDateWithinRoutinePeriod,
  ruleCoversCell,
  validateEventDatesAndDuration,
} from '@/lib/consensus';
import { expandSlotsRange } from '@/lib/dates';
import { createTranslator } from '@/lib/i18n';
import {
  addParticipant,
  confirmEvent,
  createEvent,
  getSanitizedEvent,
  rejoinParticipant,
  updateParticipant,
} from '@/lib/server/eventService';
import type { EventDTO, ParticipantDTO } from '@/lib/types';

describe('Consensus & Validation Logic', () => {
  const t = createTranslator('en');

  it('excludes pending ("Want to join") participants from consensus and ranks free stretches cleanly', () => {
    const event: EventDTO = {
      id: 'ev1',
      hostParticipantId: 'alex',
      hostName: 'Alex',
      hostUserId: null,
      discordGuildId: null,
      discordGuildName: null,
      restrictToGuild: false,
      discordChannelId: null,
      discordAnnouncementMessageId: null,
      discordScheduledEventId: null,
      discordEventUrl: null,
      title: 'Kyoto Trip',
      mode: 'dateOnly',
      status: 'polling',
      searchStart: '2026-05-01',
      searchEnd: '2026-05-08',
      dayStartMin: 540,
      dayEndMin: 1320,
      durationMode: 'fixed',
      durationValue: 3,
      location: 'Kyoto',
      description: '',
      deadline: null,
      viewModeOverride: null,
      confirmed: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const participants: ParticipantDTO[] = [
      {
        id: 'alex',
        eventId: 'ev1',
        name: 'Alex',
        color: '#3b82f6',
        status: 'responded',
        requiredByHost: true,
        hasPin: false,
        manualBusy: ['2026-05-01'],
        recurringRules: [],
        discordUserId: null,
        avatarUrl: null,
        createdAt: 1,
      },
      {
        id: 'maya',
        eventId: 'ev1',
        name: 'Maya',
        color: '#10b981',
        status: 'responded',
        requiredByHost: false,
        hasPin: false,
        manualBusy: ['2026-05-02'],
        recurringRules: [
          {
            id: 'r1',
            label: 'Wed Clinic',
            days: [2], // Wed May 6
            startMin: 540,
            endMin: 1320,
            isPublicLabel: false,
            enabled: true,
            exceptions: [],
          },
        ],
        discordUserId: null,
        avatarUrl: null,
        createdAt: 2,
      },
      {
        id: 'kevin',
        eventId: 'ev1',
        name: 'Kevin',
        color: '#f59e0b',
        status: 'pending',
        requiredByHost: false,
        hasPin: false,
        manualBusy: ['2026-05-03', '2026-05-04', '2026-05-05'],
        recurringRules: [],
        discordUserId: null,
        avatarUrl: null,
        createdAt: 3,
      },
    ];

    const res = computeConsensus(event, participants, new Set(['alex']), 'en', t);
    expect(res.respondedCount).toBe(2);
    expect(res.pendingCount).toBe(1);
    expect(res.matches.length).toBeGreaterThan(0);
    // Top match should be May 3 - May 5 (3 days, 2/2 free, ignoring pending Kevin)
    expect(res.matches[0].dateStart).toBe('2026-05-03');
    expect(res.matches[0].dateEnd).toBe('2026-05-05');
    expect(res.matches[0].freeCount).toBe(2);
  });

  it('ignores disabled recurring rules and honors per-day exceptions in timeSlot mode', () => {
    const event: EventDTO = {
      id: 'ev2',
      hostParticipantId: 'alex',
      hostName: 'Alex',
      hostUserId: null,
      discordGuildId: null,
      discordGuildName: null,
      restrictToGuild: false,
      discordChannelId: null,
      discordAnnouncementMessageId: null,
      discordScheduledEventId: null,
      discordEventUrl: null,
      title: 'Game Night',
      mode: 'timeSlot',
      status: 'polling',
      searchStart: '2026-05-11',
      searchEnd: '2026-05-12',
      dayStartMin: 1080, // 18:00
      dayEndMin: 1200, // 20:00
      durationMode: 'fixed',
      durationValue: 4, // 2 hours
      location: 'Lounge',
      description: '',
      deadline: null,
      viewModeOverride: null,
      confirmed: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const participants: ParticipantDTO[] = [
      {
        id: 'alex',
        eventId: 'ev2',
        name: 'Alex',
        color: '#3b82f6',
        status: 'responded',
        requiredByHost: true,
        hasPin: false,
        manualBusy: [],
        recurringRules: [
          {
            id: 'r-disabled',
            label: 'Disabled Rule',
            days: [0, 1], // Mon, Tue
            startMin: 1080,
            endMin: 1200,
            isPublicLabel: false,
            enabled: false,
            exceptions: [],
          },
          {
            id: 'r-active',
            label: 'Work',
            days: [0, 1], // Mon May 11, Tue May 12
            startMin: 1080,
            endMin: 1200,
            isPublicLabel: false,
            enabled: true,
            exceptions: expandSlotsRange('2026-05-12', 1080, 1200), // Free on Tue May 12
          },
        ],
        discordUserId: null,
        avatarUrl: null,
        createdAt: 1,
      },
    ];

    const res = computeConsensus(event, participants, new Set(['alex']), 'en', t);
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0].dateStart).toBe('2026-05-12');
    expect(res.matches[0].freeCount).toBe(1);
  });

  it('enforces Target Days <= range span and Response Deadline <= Search Start', () => {
    const tooManyDays = validateEventDatesAndDuration({
      mode: 'dateOnly',
      searchStart: '2026-05-01',
      searchEnd: '2026-05-03',
      dayStartMin: 540,
      dayEndMin: 1320,
      durationMode: 'fixed',
      durationValue: 4,
      deadline: null,
    });
    expect(tooManyDays.ok).toBe(false);
    expect(tooManyDays.code).toBe('DURATION_EXCEEDS_RANGE');

    const badDeadline = validateEventDatesAndDuration({
      mode: 'dateOnly',
      searchStart: '2026-05-01',
      searchEnd: '2026-05-10',
      dayStartMin: 540,
      dayEndMin: 1320,
      durationMode: 'fixed',
      durationValue: 3,
      deadline: '2026-05-02T12:00',
    });
    expect(badDeadline.ok).toBe(false);
    expect(badDeadline.code).toBe('INVALID_DEADLINE');
  });

  it('supports 15-min slots across 00:00-24:00 and whole-day routine date exclusions in timeSlot mode', () => {
    const event: EventDTO = {
      id: 'ev15',
      hostParticipantId: 'alex',
      hostName: 'Alex',
      hostUserId: null,
      discordGuildId: null,
      discordGuildName: null,
      restrictToGuild: false,
      discordChannelId: null,
      discordAnnouncementMessageId: null,
      discordScheduledEventId: null,
      discordEventUrl: null,
      title: 'Midnight & Morning',
      mode: 'timeSlot',
      status: 'polling',
      searchStart: '2026-05-11',
      searchEnd: '2026-05-12',
      dayStartMin: 0,
      dayEndMin: 1440,
      durationMode: 'fixed',
      durationValue: 2, // 1 hour = 4 x 15-min slots
      location: '',
      description: '',
      deadline: null,
      viewModeOverride: null,
      confirmed: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const participants: ParticipantDTO[] = [
      {
        id: 'alex',
        eventId: 'ev15',
        name: 'Alex',
        color: '#3b82f6',
        status: 'responded',
        requiredByHost: true,
        hasPin: false,
        manualBusy: expandSlotsRange('2026-05-11', 0, 1440), // busy all day May 11
        recurringRules: [
          {
            id: 'r-work',
            label: 'Work',
            days: [0, 1], // Mon May 11, Tue May 12
            startMin: 0,
            endMin: 1365, // 00:00 - 22:45
            isPublicLabel: true,
            enabled: true,
            exceptions: ['2026-05-12'], // whole-day exclusion
          },
        ],
        discordUserId: null,
        avatarUrl: null,
        createdAt: 1,
      },
    ];

    const res = computeConsensus(event, participants, new Set(['alex']), 'en', t);
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0].dateStart).toBe('2026-05-12');
    expect(res.matches[0].startMin).toBe(0);
    expect(res.matches[0].endMin).toBe(1440);
    expect(res.matches[0].keys).toHaveLength(96);
  });
});

describe('SQLite Persistence & Server-Side Privacy', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncslot-test-'));
  const tempDb = path.join(tempDir, 'test.db');
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevSupabaseUrl = process.env.SUPABASE_URL;
  const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevSecretKey = process.env.SUPABASE_SECRET_KEY;

  beforeAll(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.EVENTS_DB_PATH = tempDb;
  });

  afterAll(() => {
    delete process.env.EVENTS_DB_PATH;
    if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevSupabaseUrl !== undefined) process.env.SUPABASE_URL = prevSupabaseUrl;
    if (prevServiceKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
    if (prevSecretKey !== undefined) process.env.SUPABASE_SECRET_KEY = prevSecretKey;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore Windows SQLite lock cleanup if still held
    }
  });

  it('strips private labels and disabled recurring rules from non-owners, supports PIN rejoin and confirm/unlock', async () => {
    const created = await createEvent({
      title: 'Discord Meetup',
      hostName: 'Alex',
      hostColor: '#3b82f6',
      mode: 'timeSlot',
      searchStart: '2026-05-11',
      searchEnd: '2026-05-13',
      dayStartMin: 540,
      dayEndMin: 1320,
      durationMode: 'fixed',
      durationValue: 4,
      location: 'Cafe',
      description: 'Bring cards',
      deadline: '2026-05-10T18:00',
    });

    // Host adds one private active rule, one public rule, and one disabled rule
    await updateParticipant(
      created.eventId,
      created.participantId,
      { participantToken: created.participantToken },
      {
        status: 'responded',
        recurringRules: [
          {
            id: 'rule-private',
            label: 'Secret Internship',
            days: [0, 1],
            startMin: 540,
            endMin: 1080,
            isPublicLabel: false,
            enabled: true,
            exceptions: [],
          },
          {
            id: 'rule-public',
            label: 'Gym Class',
            days: [2],
            startMin: 1080,
            endMin: 1200,
            isPublicLabel: true,
            enabled: true,
            exceptions: [],
          },
          {
            id: 'rule-off',
            label: 'Paused Routine',
            days: [0],
            startMin: 1200,
            endMin: 1320,
            isPublicLabel: true,
            enabled: false,
            exceptions: [],
          },
        ],
      }
    );

    const guest = await addParticipant(created.eventId, {
      name: 'Maya',
      color: '#10b981',
      pin: '4321',
    });

    // Fetch as Maya: Alex's private label must be stripped and disabled rule must be hidden
    const mayaView = (await getSanitizedEvent(created.eventId, { participantToken: guest.participantToken }))!;
    expect(mayaView.viewer.isHost).toBe(false);
    expect(mayaView.viewer.participantId).toBe(guest.participantId);

    const alexFromMaya = mayaView.participants.find((p) => p.id === created.participantId)!;
    expect(alexFromMaya.recurringRules).toHaveLength(2);
    expect(alexFromMaya.recurringRules.find((r) => r.id === 'rule-private')?.label).toBe('');
    expect(alexFromMaya.recurringRules.find((r) => r.id === 'rule-public')?.label).toBe('Gym Class');
    expect(alexFromMaya.recurringRules.find((r) => r.id === 'rule-off')).toBeUndefined();

    // Wrong PIN throws 401; right PIN issues new token
    await expect(rejoinParticipant(created.eventId, { participantId: guest.participantId, pin: '0000' })).rejects.toThrow();
    const rejoined = await rejoinParticipant(created.eventId, { participantId: guest.participantId, pin: '4321' });
    expect(rejoined.participantId).toBe(guest.participantId);
    expect(rejoined.participantToken).toBeTruthy();

    // Host confirms a window
    const confirmedState = await confirmEvent(
      created.eventId,
      created.hostToken,
      expandSlotsRange('2026-05-11', 1080, 1200)
    );
    expect(confirmedState.event.status).toBe('confirmed');
    expect(confirmedState.event.confirmed?.dateStart).toBe('2026-05-11');
  });

  it('defines strict RLS and Realtime publication on supabase/schema.sql', () => {
    const schemaPath = path.resolve(process.cwd(), 'supabase', 'schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf8');

    expect(sql).toMatch(/ALTER TABLE public\.events ENABLE ROW LEVEL SECURITY;/);
    expect(sql).toMatch(/ALTER TABLE public\.participants ENABLE ROW LEVEL SECURITY;/);
    expect(sql).toMatch(/ALTER TABLE public\.recurring_rules ENABLE ROW LEVEL SECURITY;/);
    expect(sql).toMatch(/ALTER TABLE public\.event_signals ENABLE ROW LEVEL SECURITY;/);

    // Only event_signals has an anon SELECT policy
    const policyMatches = sql.match(/CREATE POLICY/gi) || [];
    expect(policyMatches).toHaveLength(1);
    expect(sql).toMatch(/ON public\.event_signals\s+FOR SELECT\s+TO anon/i);
    expect(sql).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.event_signals;/);
  });

  it('respects optional routine effective date period (startDate/endDate) in ruleCoversCell', () => {
    const baseRule = {
      id: 'r-period',
      label: 'Seasonal Shift',
      days: [0, 2, 4], // Mon, Wed, Fri
      startMin: 540,
      endMin: 720,
      isPublicLabel: true,
      enabled: true,
      exceptions: [],
    };

    // Both startDate and endDate set: 2026-12-07 (Mon) .. 2026-12-16 (Wed)
    const bounded = { ...baseRule, startDate: '2026-12-07', endDate: '2026-12-16' };
    expect(isDateWithinRoutinePeriod(bounded, '2026-12-04')).toBe(false);
    expect(isDateWithinRoutinePeriod(bounded, '2026-12-07')).toBe(true);
    expect(isDateWithinRoutinePeriod(bounded, '2026-12-16')).toBe(true);
    expect(isDateWithinRoutinePeriod(bounded, '2026-12-18')).toBe(false);
    expect(ruleCoversCell('timeSlot', bounded, '2026-12-04', 540)).toBe(false);
    expect(ruleCoversCell('timeSlot', bounded, '2026-12-07', 540)).toBe(true);
    expect(ruleCoversCell('timeSlot', bounded, '2026-12-16', 540)).toBe(true);
    expect(ruleCoversCell('timeSlot', bounded, '2026-12-18', 540)).toBe(false);

    // startDate only
    const startOnly = { ...baseRule, startDate: '2026-12-09', endDate: null };
    expect(ruleCoversCell('dateOnly', startOnly, '2026-12-07', null)).toBe(false);
    expect(ruleCoversCell('dateOnly', startOnly, '2026-12-09', null)).toBe(true);
    expect(ruleCoversCell('dateOnly', startOnly, '2026-12-25', null)).toBe(true);

    // endDate only
    const endOnly = { ...baseRule, startDate: null, endDate: '2026-12-11' };
    expect(ruleCoversCell('dateOnly', endOnly, '2026-12-07', null)).toBe(true);
    expect(ruleCoversCell('dateOnly', endOnly, '2026-12-11', null)).toBe(true);
    expect(ruleCoversCell('dateOnly', endOnly, '2026-12-14', null)).toBe(false);

    // Neither set -> ongoing
    expect(ruleCoversCell('dateOnly', baseRule, '2026-12-07', null)).toBe(true);
    expect(ruleCoversCell('dateOnly', baseRule, '2027-03-01', null)).toBe(true);
  });
});
