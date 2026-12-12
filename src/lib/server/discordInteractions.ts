import crypto from 'node:crypto';
import { formatDateSpan, getTodayDateStr } from '../dates';
import type { EventDTO } from '../types';
import { resolveConfirmedTimestamps, SYNCSLOT_EMBED_COLOR } from './discordApi';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/**
 * Verify a Discord HTTP Interaction Ed25519 signature against the raw request body.
 */
export function verifyDiscordInteractionSignature(params: {
  publicKeyHex: string;
  signatureHex: string;
  timestamp: string;
  rawBody: string;
}): boolean {
  const pubHex = (params.publicKeyHex || '').trim();
  const sigHex = (params.signatureHex || '').trim();
  const ts = params.timestamp || '';

  if (!/^[0-9a-fA-F]{64}$/.test(pubHex) || !/^[0-9a-fA-F]{128}$/.test(sigHex) || !ts) {
    return false;
  }

  try {
    const derKey = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pubHex, 'hex')]);
    const publicKey = crypto.createPublicKey({ key: derKey, format: 'der', type: 'spki' });
    const payload = Buffer.from(`${ts}${params.rawBody}`, 'utf8');
    const signature = Buffer.from(sigHex, 'hex');
    return crypto.verify(null, payload, publicKey, signature);
  } catch {
    return false;
  }
}

export interface GuildInteractionEventSummary {
  event: EventDTO;
  respondedCount: number;
  participantCount: number;
}

export interface DiscordInteractionLinkButton {
  type: 2;
  style: 5;
  label: string;
  url: string;
}

export interface DiscordInteractionActionRow {
  type: 1;
  components: DiscordInteractionLinkButton[];
}

export interface DiscordInteractionCommandResponse {
  type: 4;
  data: {
    embeds: Array<Record<string, unknown>>;
    components: DiscordInteractionActionRow[];
    flags?: number;
  };
}

/**
 * Build the Discord interaction embed + launch link buttons for `/syncslot`.
 */
export function buildSyncSlotCommandResponse(params: {
  subcommand: 'open' | 'events';
  share: boolean;
  appBaseUrl: string;
  events: GuildInteractionEventSummary[];
  todayDateStr?: string;
}): DiscordInteractionCommandResponse {
  const base = params.appBaseUrl.replace(/\/+$/, '');
  const today = params.todayDateStr || getTodayDateStr();

  const polling = params.events
    .filter((item) => item.event.status === 'polling')
    .slice(0, 5);
  const upcomingConfirmed = params.events
    .filter(
      (item) =>
        item.event.status === 'confirmed' &&
        item.event.confirmed !== null &&
        item.event.confirmed.dateEnd >= today
    )
    .slice(0, 5);

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];

  if (polling.length > 0) {
    const lines = polling.map(({ event, respondedCount, participantCount }) => {
      const span = formatDateSpan(event.searchStart, event.searchEnd, 'en', true);
      return `• [${event.title}](${base}/e/${event.id}) — ${span} (${respondedCount}/${participantCount} responded)`;
    });
    fields.push({
      name: 'Polling Events',
      value: lines.join('\n').slice(0, 1024),
      inline: false,
    });
  }

  if (upcomingConfirmed.length > 0) {
    const lines = upcomingConfirmed.map(({ event }) => {
      const { startUnix } = resolveConfirmedTimestamps(event.confirmed!);
      return `• [${event.title}](${base}/e/${event.id}) — <t:${startUnix}:F>`;
    });
    fields.push({
      name: 'Upcoming Confirmed',
      value: lines.join('\n').slice(0, 1024),
      inline: false,
    });
  }

  const hasEvents = polling.length > 0 || upcomingConfirmed.length > 0;
  const description =
    params.subcommand === 'events'
      ? hasEvents
        ? 'Active polling and upcoming confirmed events linked to this Discord server:'
        : 'No active polling or upcoming confirmed events are linked to this server yet.'
      : hasEvents
      ? 'Vote on availability, inspect calendars, or create a new group event in SyncSlot.'
      : 'No active events linked to this server yet. Create a new event in SyncSlot to get started!';

  const embed: Record<string, unknown> = {
    title:
      params.subcommand === 'events'
        ? 'SyncSlot Server Events'
        : 'SyncSlot — Group Event Scheduling',
    url: `${base}/`,
    color: SYNCSLOT_EMBED_COLOR,
    description,
    fields,
    footer: { text: 'SyncSlot · Source of Truth for Group Scheduling' },
  };

  const components: DiscordInteractionActionRow[] = [
    {
      type: 1,
      components: [
        { type: 2, style: 5, label: 'Open Dashboard', url: `${base}/` },
        { type: 2, style: 5, label: 'Create New Event', url: `${base}/new` },
        { type: 2, style: 5, label: 'My Account', url: `${base}/account` },
      ],
    },
  ];

  const featured = [...polling, ...upcomingConfirmed].slice(0, 3);
  if (featured.length > 0) {
    components.push({
      type: 1,
      components: featured.map(({ event }) => ({
        type: 2,
        style: 5,
        label: (event.title.trim() || 'Open Event').slice(0, 60),
        url: `${base}/e/${event.id}`,
      })),
    });
  }

  return {
    type: 4,
    data: {
      embeds: [embed],
      components,
      ...(params.share ? {} : { flags: 64 }),
    },
  };
}
