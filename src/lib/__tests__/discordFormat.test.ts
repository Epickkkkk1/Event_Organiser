import { describe, expect, it } from 'vitest';
import { formatDiscordTimestamp, formatPendingMentions } from '@/lib/discordFormat';
import type { ParticipantDTO } from '@/lib/types';

function makeParticipant(overrides: Partial<ParticipantDTO>): ParticipantDTO {
  return {
    id: 'p1',
    eventId: 'e1',
    name: 'User',
    color: '#0f766e',
    status: 'pending',
    requiredByHost: false,
    hasPin: false,
    manualBusy: [],
    recurringRules: [],
    discordUserId: null,
    avatarUrl: null,
    createdAt: 1,
    ...overrides,
  };
}

describe('discordFormat helpers', () => {
  it('formats date and optional minute-of-day into HKT <t:UNIX:STYLE> tags', () => {
    // 2026-05-15 18:30 HKT (UTC+8) = 2026-05-15T10:30:00.000Z
    const expectedSlotUnix = Math.floor(Date.parse('2026-05-15T10:30:00.000Z') / 1000);
    expect(formatDiscordTimestamp('2026-05-15', 1110, 'F')).toBe(`<t:${expectedSlotUnix}:F>`);
    expect(formatDiscordTimestamp('2026-05-15', 1110, 'R')).toBe(`<t:${expectedSlotUnix}:R>`);

    // 2026-05-15 00:00 HKT (UTC+8) = 2026-05-14T16:00:00.000Z
    const expectedDateUnix = Math.floor(Date.parse('2026-05-14T16:00:00.000Z') / 1000);
    expect(formatDiscordTimestamp('2026-05-15', null)).toBe(`<t:${expectedDateUnix}:F>`);
    expect(formatDiscordTimestamp('invalid', 0)).toBe('');
  });

  it('formats deduplicated pending Discord mentions and ignores responded or non-Discord participants', () => {
    const participants: ParticipantDTO[] = [
      makeParticipant({ id: 'p1', status: 'responded', discordUserId: '111' }),
      makeParticipant({ id: 'p2', status: 'pending', discordUserId: '222' }),
      makeParticipant({ id: 'p3', status: 'pending', discordUserId: null }),
      makeParticipant({ id: 'p4', status: 'pending', discordUserId: '333' }),
      makeParticipant({ id: 'p5', status: 'pending', discordUserId: '222' }),
    ];

    expect(formatPendingMentions(participants)).toBe('<@222> <@333>');
    expect(formatPendingMentions([makeParticipant({ status: 'responded', discordUserId: '111' })])).toBe('');
  });
});
