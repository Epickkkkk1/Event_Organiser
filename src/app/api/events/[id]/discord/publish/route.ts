import { NextResponse } from 'next/server';
import {
  createOrUpdateScheduledEvent,
  isDiscordBotConfigured,
  postConfirmedAnnouncement,
} from '@/lib/server/discordApi';
import {
  getAuthorizedHostEvent,
  resolveSessionGuilds,
  ServiceError,
  updateEventDiscordMetadata,
} from '@/lib/server/eventService';
import {
  handleRouteError,
  readAuthContext,
  readOptionalJsonBody,
  requireSessionFromRequest,
  resolveAppBaseUrl,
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

    if (state.event.status !== 'confirmed' || !state.event.confirmed) {
      throw new ServiceError(
        400,
        'EVENT_NOT_CONFIRMED',
        'Event must be confirmed before publishing to Discord'
      );
    }

    if (!isDiscordBotConfigured()) {
      throw new ServiceError(
        503,
        'DISCORD_BOT_NOT_CONFIGURED',
        'DISCORD_BOT_TOKEN is not configured'
      );
    }

    const body = await readOptionalJsonBody(req);
    const requestedGuildId = typeof body.guildId === 'string' ? body.guildId.trim() : '';
    const guildId = requestedGuildId || state.event.discordGuildId;

    if (!guildId) {
      throw new ServiceError(
        400,
        'MISSING_GUILD_ID',
        'A Discord server ID is required to publish a scheduled event'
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

    const voiceChannelId =
      typeof body.voiceChannelId === 'string' && body.voiceChannelId.trim()
        ? body.voiceChannelId.trim()
        : null;

    const appBaseUrl = resolveAppBaseUrl(req);
    const existingScheduledEventId =
      guildId === state.event.discordGuildId ? state.event.discordScheduledEventId : null;

    const scheduled = await createOrUpdateScheduledEvent({
      guildId,
      scheduledEventId: existingScheduledEventId,
      event: state.event,
      confirmed: state.event.confirmed,
      voiceChannelId,
      appBaseUrl,
    });

    let announcementMessageId: string | null = null;
    const requestedChannelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
    const targetChannelId = requestedChannelId || state.event.discordChannelId;

    if (body.postAnnouncement && targetChannelId) {
      const announced = await postConfirmedAnnouncement({
        channelId: targetChannelId,
        event: state.event,
        confirmed: state.event.confirmed,
        scheduledEventUrl: scheduled.url,
        appBaseUrl,
      });
      announcementMessageId = announced.id;
    }

    const updated = await updateEventDiscordMetadata(id, auth, {
      ...(guildId !== state.event.discordGuildId
        ? { discordGuildId: guildId, discordGuildName: matchedGuild.name }
        : {}),
      ...(requestedChannelId ? { discordChannelId: requestedChannelId } : {}),
      discordScheduledEventId: scheduled.id,
      discordEventUrl: scheduled.url,
    });

    return NextResponse.json({
      scheduledEventId: scheduled.id,
      scheduledEventUrl: scheduled.url,
      announcementMessageId,
      event: updated.event,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
