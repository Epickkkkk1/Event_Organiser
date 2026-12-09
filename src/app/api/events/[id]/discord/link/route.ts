import { NextResponse } from 'next/server';
import {
  DiscordApiError,
  getGuildScheduledEvent,
  isDiscordBotConfigured,
  parseDiscordEventUrl,
} from '@/lib/server/discordApi';
import {
  getAuthorizedHostEvent,
  resolveSessionGuilds,
  ServiceError,
  syncDiscordInterestedUsers,
  updateEventDiscordMetadata,
} from '@/lib/server/eventService';
import {
  handleRouteError,
  readAuthContext,
  readOptionalJsonBody,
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

    const state = await getAuthorizedHostEvent(id, auth);
    const body = await readOptionalJsonBody(req);

    if (body.unlink === true) {
      const updated = await updateEventDiscordMetadata(id, auth, {
        discordScheduledEventId: null,
        discordEventUrl: null,
      });
      return NextResponse.json({
        unlinked: true,
        event: updated.event,
        state: updated,
      });
    }

    let guildId = '';
    let scheduledEventId = '';

    const rawUrl = typeof body.eventUrl === 'string' ? body.eventUrl.trim() : '';
    if (rawUrl) {
      const parsed = parseDiscordEventUrl(rawUrl);
      if (!parsed) {
        throw new ServiceError(
          400,
          'INVALID_DISCORD_EVENT',
          'Provide a valid Discord event URL (https://discord.com/events/GUILD_ID/EVENT_ID)'
        );
      }
      guildId = parsed.guildId;
      scheduledEventId = parsed.scheduledEventId;
    } else {
      const rawGuild = typeof body.guildId === 'string' ? body.guildId.trim() : '';
      const rawEventId =
        typeof body.scheduledEventId === 'string' ? body.scheduledEventId.trim() : '';
      guildId = rawGuild || state.event.discordGuildId || '';
      scheduledEventId = rawEventId;
    }

    if (!guildId || !scheduledEventId || !/^[A-Za-z0-9_-]{3,64}$/.test(scheduledEventId)) {
      throw new ServiceError(
        400,
        'INVALID_DISCORD_EVENT',
        'Provide a valid Discord event URL or scheduled event ID'
      );
    }

    const userGuilds = await resolveSessionGuilds(session);
    const matchedGuild = userGuilds.find((g) => g.id === guildId);
    if (!matchedGuild) {
      throw new ServiceError(
        403,
        'GUILD_RESTRICTED',
        'You must be a member of the selected Discord server'
      );
    }

    if (isDiscordBotConfigured()) {
      try {
        await getGuildScheduledEvent(guildId, scheduledEventId);
      } catch (err) {
        if (err instanceof DiscordApiError && err.status === 404) {
          throw new ServiceError(
            404,
            'DISCORD_EVENT_NOT_FOUND',
            'The specified Discord scheduled event was not found'
          );
        }
        throw err;
      }
    }

    const scheduledEventUrl = `https://discord.com/events/${guildId}/${scheduledEventId}`;
    await updateEventDiscordMetadata(id, auth, {
      discordGuildId: guildId,
      discordGuildName: matchedGuild.name,
      discordScheduledEventId: scheduledEventId,
      discordEventUrl: scheduledEventUrl,
    });

    const sync = await syncDiscordInterestedUsers(id, { force: true, silent: true });
    const fresh = await getAuthorizedHostEvent(id, auth);

    return NextResponse.json({
      scheduledEventId,
      scheduledEventUrl,
      sync,
      event: fresh.event,
      state: fresh,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
