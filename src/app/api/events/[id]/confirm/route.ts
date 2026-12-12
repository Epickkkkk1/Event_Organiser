import { NextResponse } from 'next/server';
import { confirmEvent } from '@/lib/server/eventService';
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
    const body = await req.json();
    const updated = await confirmEvent(id, { session, hostToken }, body.keys, resolveAppBaseUrl(req));
    return NextResponse.json(updated);
  } catch (err) {
    return handleRouteError(err);
  }
}
