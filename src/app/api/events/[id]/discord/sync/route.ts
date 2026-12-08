import { NextResponse } from 'next/server';
import { isDiscordBotConfigured } from '@/lib/server/discordApi';
import {
  getAuthorizedEvent,
  ServiceError,
  syncDiscordInterestedUsers,
} from '@/lib/server/eventService';
import {
  handleRouteError,
  readAuthContext,
  requireSessionFromRequest,
} from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const session = requireSessionFromRequest(req);
    const { hostToken } = readAuthContext(req);
    const auth = { session, hostToken };

    const state = await getAuthorizedEvent(id, auth);

    if (!isDiscordBotConfigured()) {
      throw new ServiceError(
        503,
        'DISCORD_BOT_NOT_CONFIGURED',
        'DISCORD_BOT_TOKEN is not configured'
      );
    }

    if (!state.event.discordGuildId || !state.event.discordScheduledEventId) {
      throw new ServiceError(
        400,
        'NO_LINKED_DISCORD_EVENT',
        'No Discord scheduled event is linked to this SyncSlot event'
      );
    }

    const sync = await syncDiscordInterestedUsers(id, { force: true, silent: false });
    const fresh = await getAuthorizedEvent(id, auth);

    return NextResponse.json({
      ...sync,
      state: fresh,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
