import { NextResponse } from 'next/server';
import { rejoinParticipant } from '@/lib/server/eventService';
import { handleRouteError } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const result = await rejoinParticipant(id, body);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
