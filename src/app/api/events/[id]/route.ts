import { NextResponse } from 'next/server';
import { getSanitizedEvent, updateEvent } from '@/lib/server/eventService';
import { handleRouteError, readAuthTokens } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const tokens = readAuthTokens(req);
    const data = await getSanitizedEvent(id, tokens);
    if (!data) {
      return NextResponse.json({ error: 'EVENT_NOT_FOUND' }, { status: 404 });
    }
    return NextResponse.json(data);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { hostToken } = readAuthTokens(req);
    const body = await req.json();
    const updated = await updateEvent(id, hostToken, body);
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}
