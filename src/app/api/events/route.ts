import { NextResponse } from 'next/server';
import { createEvent, listEventsForSession } from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const events = await listEventsForSession(session);
    return NextResponse.json({ events });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const body = await req.json();
    const created = await createEvent(body, session);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
