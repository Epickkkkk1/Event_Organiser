import { NextResponse } from 'next/server';
import { getSessionFromRequest, SESSION_COOKIE_NAME, type SessionPayload } from './auth';
import { ServiceError } from './eventService';

export const SESSION_COOKIE_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface ViewerAuth {
  session?: SessionPayload | null;
  hostToken?: string | null;
  participantToken?: string | null;
}

export function readAuthTokens(req: Request) {
  return {
    hostToken: req.headers.get('x-host-token'),
    participantToken: req.headers.get('x-participant-token'),
  };
}

export function readAuthContext(req: Request): ViewerAuth {
  return {
    session: getSessionFromRequest(req),
    hostToken: req.headers.get('x-host-token'),
    participantToken: req.headers.get('x-participant-token'),
  };
}

export function requireSessionFromRequest(req: Request): SessionPayload {
  const session = getSessionFromRequest(req);
  if (!session) {
    throw new ServiceError(401, 'UNAUTHENTICATED', 'Sign in with Discord to continue');
  }
  return session;
}

export function parseCookieValue(req: Request, cookieName: string): string | null {
  const cookieHeader = req.headers.get('cookie');
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const name = pair.slice(0, eqIdx).trim();
    if (name !== cookieName) continue;
    const raw = pair.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function setSessionCookie(res: NextResponse, signedValue: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, signedValue, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_COOKIE_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 0,
  });
}

export function handleRouteError(err: unknown) {
  if (err instanceof ServiceError) {
    return NextResponse.json({ error: err.code, message: err.message }, { status: err.status });
  }
  console.error('API Error:', err);
  return NextResponse.json({ error: 'INTERNAL_ERROR' }, { status: 500 });
}
