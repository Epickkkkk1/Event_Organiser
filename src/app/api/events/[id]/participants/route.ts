import { NextResponse } from 'next/server';
import { addParticipant } from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const session = requireSessionFromRequest(req);
    let body: { name?: string; color?: string; applySavedRoutines?: boolean } = {};
    try {
      body = (await req.json()) as { name?: string; color?: string; applySavedRoutines?: boolean };
    } catch {
      body = {};
    }
    const result = await addParticipant(id, body, session);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
