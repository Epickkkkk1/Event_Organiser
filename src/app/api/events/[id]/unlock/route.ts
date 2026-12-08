import { NextResponse } from 'next/server';
import { unlockEvent } from '@/lib/server/eventService';
import { handleRouteError, readAuthTokens } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { hostToken } = readAuthTokens(req);
    const updated = await unlockEvent(id, hostToken);
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}
