import { NextResponse } from 'next/server';
import { markUserDayFree, ServiceError } from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val: string): boolean {
  if (!ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export async function POST(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const body = (await req.json()) as { date?: unknown };
    const date = typeof body?.date === 'string' ? body.date.trim() : '';

    if (!isValidIsoDate(date)) {
      throw new ServiceError(400, 'INVALID_DATE', 'date must be a valid YYYY-MM-DD string');
    }

    const result = await markUserDayFree(session.userId, date);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleRouteError(err);
  }
}
