import { NextResponse } from 'next/server';
import {
  isDiscordBotConfigured,
  postOrUpdatePollAnnouncement,
} from '@/lib/server/discordApi';
import {
  getAuthorizedHostEvent,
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

    if (!isDiscordBotConfigured()) {
      throw new ServiceError(
        503,
        'DISCORD_BOT_NOT_CONFIGURED',
        'DISCORD_BOT_TOKEN is not configured'
      );
    }

    const body = await readOptionalJsonBody(req);
    const requestedChannelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
    const channelId = requestedChannelId || state.event.discordChannelId;

    if (!channelId) {
      throw new ServiceError(
        400,
        'MISSING_CHANNEL_ID',
        'A Discord text channel ID is required to post an announcement'
      );
    }

    const existingMessageId =
      channelId === state.event.discordChannelId
        ? state.event.discordAnnouncementMessageId
        : null;

    const respondedCount = state.participants.filter((p) => p.status === 'responded').length;
    const totalCount = state.participants.length;

    const posted = await postOrUpdatePollAnnouncement({
      channelId,
      messageId: existingMessageId,
      event: state.event,
      appBaseUrl: resolveAppBaseUrl(req),
      respondedCount,
      totalCount,
    });

    const updated = await updateEventDiscordMetadata(id, auth, {
      discordChannelId: channelId,
      discordAnnouncementMessageId: posted.id,
    });

    return NextResponse.json({
      channelId,
      messageId: posted.id,
      event: updated.event,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
