import { NextResponse } from 'next/server';
import { unlockEvent } from '@/lib/server/eventService';
import {
  handleRouteError,
  readAuthContext,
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
    const updated = await unlockEvent(id, { session, hostToken }, resolveAppBaseUrl(req));
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}
