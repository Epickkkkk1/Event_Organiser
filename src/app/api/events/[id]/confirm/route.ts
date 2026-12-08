import { NextResponse } from 'next/server';
import { confirmEvent } from '@/lib/server/eventService';
import { handleRouteError, readAuthTokens } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { hostToken } = readAuthTokens(req);
    const body = await req.json();
    const updated = await confirmEvent(id, hostToken, body.keys);
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}
