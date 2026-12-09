import { NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/server/auth';
import { getAuthorizedEvent, getRepo } from '@/lib/server/eventService';
import { handleRouteError } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const session = getSessionFromRequest(req);

    if (session) {
      const state = await getAuthorizedEvent(id, { session });
      const repo = await getRepo();
      const participant = await repo.getParticipantByDiscordUser(id, session.userId);
      if (participant) {
        return NextResponse.json({
          participantId: participant.id,
          state,
        });
      }
    }

    return NextResponse.json(
      {
        error: 'DEPRECATED_USE_DISCORD_AUTH',
        message: 'PIN rejoin has been replaced by Discord authentication.',
      },
      { status: 410 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
