import { NextResponse } from 'next/server';
import { deleteEvent, getAuthorizedEvent, updateEvent } from '@/lib/server/eventService';
import {
  handleRouteError,
  readAuthContext,
  requireSessionFromRequest,
  resolveAppBaseUrl,
} from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = readAuthContext(req);
    const data = await getAuthorizedEvent(id, auth);
    return NextResponse.json(data);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const session = requireSessionFromRequest(req);
    const { hostToken } = readAuthContext(req);
    const body = await req.json();
    const updated = await updateEvent(id, { session, hostToken }, body, resolveAppBaseUrl(req));
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const session = requireSessionFromRequest(req);
    const { hostToken } = readAuthContext(req);
    await deleteEvent(id, { session, hostToken });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
