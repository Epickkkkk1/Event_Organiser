import { NextResponse } from 'next/server';
import { isSecureRequest } from '@/lib/server/auth';
import { clearSessionCookie } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, isSecureRequest(req));
  return res;
}
