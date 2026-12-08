import type { EventDTO, ParticipantDTO } from './types';

export type EventWithDiscord = EventDTO & {
  discordChannelId?: string | null;
  discordAnnouncementMessageId?: string | null;
  discordScheduledEventId?: string | null;
  discordEventUrl?: string | null;
};

export interface DiscordChannelOption {
  id: string;
  name: string;
}

export interface DiscordGuildChannels {
  id: string;
  name: string;
  icon?: string | null;
  textChannels: DiscordChannelOption[];
  voiceChannels: DiscordChannelOption[];
}

export interface DiscordGuildsResponse {
  botConfigured: boolean;
  guilds: DiscordGuildChannels[];
}

export type DiscordTimestampStyle = 'F' | 'f' | 'D' | 'R';

/**
 * Formats a YYYY-MM-DD date string and optional minute-of-day into a Discord
 * dynamic timestamp token (`<t:UNIX:STYLE>`).
 */
export function formatDiscordTimestamp(
  dateStr: string,
  minOfDay?: number | null,
  style: DiscordTimestampStyle = 'F'
): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return '';
  }
  const [year, month, day] = parts;
  const totalMinutes =
    minOfDay !== null && minOfDay !== undefined && Number.isFinite(minOfDay)
      ? Math.max(0, Math.floor(minOfDay))
      : 0;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const unix = Math.floor(new Date(year, month - 1, day, hours, minutes, 0, 0).getTime() / 1000);
  return `<t:${unix}:${style}>`;
}

/**
 * Formats pending participants who have a linked Discord user ID as `<@id1> <@id2>`.
 */
export function formatPendingMentions(participants: ParticipantDTO[]): string {
  const seen = new Set<string>();
  const mentions: string[] = [];
  for (const p of participants) {
    if (p.status !== 'pending' || !p.discordUserId) continue;
    if (seen.has(p.discordUserId)) continue;
    seen.add(p.discordUserId);
    mentions.push(`<@${p.discordUserId}>`);
  }
  return mentions.join(' ');
}
