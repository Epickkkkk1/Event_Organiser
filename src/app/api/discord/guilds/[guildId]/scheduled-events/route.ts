import { NextResponse } from 'next/server';
import {
  isDiscordBotConfigured,
  listGuildScheduledEvents,
} from '@/lib/server/discordApi';
import { resolveSessionGuilds, ServiceError } from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ guildId: string }> }
) {
  try {
    const { guildId } = await context.params;
    const session = requireSessionFromRequest(req);

    const userGuilds = await resolveSessionGuilds(session);
    const matchedGuild = userGuilds.find((g) => g.id === guildId);
    if (!matchedGuild) {
      throw new ServiceError(
        403,
        'GUILD_RESTRICTED',
        'You must be a member of the selected Discord server'
      );
    }

    if (!isDiscordBotConfigured()) {
      return NextResponse.json({ botConfigured: false, events: [] });
    }

    const events = await listGuildScheduledEvents(guildId);
    return NextResponse.json({ botConfigured: true, events });
  } catch (err) {
    return handleRouteError(err);
  }
}
