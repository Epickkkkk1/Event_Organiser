import { NextResponse } from 'next/server';
import { createEvent } from '@/lib/server/eventService';
import { handleRouteError } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const created = await createEvent(body);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
