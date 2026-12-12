import { NextResponse } from 'next/server';
import {
  buildSyncSlotCommandResponse,
  verifyDiscordInteractionSignature,
} from '@/lib/server/discordInteractions';
import { getRepo, toEventDTO } from '@/lib/server/eventService';
import { resolveAppBaseUrl } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface DiscordCommandOption {
  name?: string;
  type?: number;
  value?: unknown;
  options?: DiscordCommandOption[];
}

interface DiscordInteractionPayload {
  type?: number;
  guild_id?: string;
  data?: {
    name?: string;
    options?: DiscordCommandOption[];
  };
}

function parseSyncSlotOptions(options?: DiscordCommandOption[]): {
  subcommand: 'open' | 'events';
  share: boolean;
} {
  let subcommand: 'open' | 'events' = 'open';
  let share = false;

  if (!Array.isArray(options) || options.length === 0) {
    return { subcommand, share };
  }

  for (const opt of options) {
    if (opt?.type === 1 && (opt.name === 'open' || opt.name === 'events')) {
      subcommand = opt.name;
      if (Array.isArray(opt.options)) {
        const shareOpt = opt.options.find((child) => child?.name === 'share');
        if (shareOpt && typeof shareOpt.value === 'boolean') {
          share = shareOpt.value;
        }
      }
      break;
    }
    if (opt?.name === 'share' && typeof opt.value === 'boolean') {
      share = opt.value;
    }
  }

  return { subcommand, share };
}

export async function POST(req: Request) {
  const publicKey = process.env.DISCORD_PUBLIC_KEY?.trim();
  if (!publicKey) {
    return NextResponse.json(
      { error: 'DISCORD_PUBLIC_KEY_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const signature = req.headers.get('x-signature-ed25519') || '';
  const timestamp = req.headers.get('x-signature-timestamp') || '';

  const valid = verifyDiscordInteractionSignature({
    publicKeyHex: publicKey,
    signatureHex: signature,
    timestamp,
    rawBody,
  });
  if (!valid) {
    return new NextResponse('Invalid request signature', { status: 401 });
  }

  let payload: DiscordInteractionPayload;
  try {
    payload = JSON.parse(rawBody) as DiscordInteractionPayload;
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  // Discord PING verification challenge
  if (payload.type === 1) {
    return NextResponse.json({ type: 1 });
  }

  if (payload.type === 2 && payload.data?.name === 'syncslot') {
    const { subcommand, share } = parseSyncSlotOptions(payload.data.options);
    const guildId = typeof payload.guild_id === 'string' ? payload.guild_id.trim() : '';
    const appBaseUrl = resolveAppBaseUrl(req);

    const summaries = [];
    if (guildId) {
      const repo = await getRepo();
      const rows = (await repo.listEventsByGuild(guildId)).slice(0, 10);
      for (const row of rows) {
        const participants = await repo.getParticipantsByEventId(row.id);
        const hostParticipant = participants.find((p) => p.id === row.host_participant_id);
        const respondedCount = participants.filter((p) => p.status === 'responded').length;
        summaries.push({
          event: toEventDTO(row, hostParticipant ? hostParticipant.name : 'Host'),
          respondedCount,
          participantCount: participants.length,
        });
      }
    }

    return NextResponse.json(
      buildSyncSlotCommandResponse({
        subcommand,
        share,
        appBaseUrl,
        events: summaries,
      })
    );
  }

  return NextResponse.json({
    type: 4,
    data: {
      content: 'Unsupported command.',
      flags: 64,
    },
  });
}
