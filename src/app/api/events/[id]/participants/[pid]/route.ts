import { NextResponse } from 'next/server';
import { removeParticipant, updateParticipant } from '@/lib/server/eventService';
import {
  handleRouteError,
  readAuthContext,
  requireSessionFromRequest,
} from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; pid: string }> }
) {
  try {
    const { id, pid } = await context.params;
    const session = requireSessionFromRequest(req);
    const { hostToken, participantToken } = readAuthContext(req);
    const body = await req.json();
    const updated = await updateParticipant(id, pid, { session, hostToken, participantToken }, body);
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; pid: string }> }
) {
  try {
    const { id, pid } = await context.params;
    const session = requireSessionFromRequest(req);
    const { hostToken, participantToken } = readAuthContext(req);
    const updated = await removeParticipant(id, { session, hostToken, participantToken }, pid);
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}
