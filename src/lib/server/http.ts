import { NextResponse } from 'next/server';
import { ServiceError } from './eventService';

export function readAuthTokens(req: Request) {
  return {
    hostToken: req.headers.get('x-host-token'),
    participantToken: req.headers.get('x-participant-token'),
  };
}

export function handleRouteError(err: unknown) {
  if (err instanceof ServiceError) {
    return NextResponse.json({ error: err.code, message: err.message }, { status: err.status });
  }
  console.error('API Error:', err);
  return NextResponse.json({ error: 'INTERNAL_ERROR' }, { status: 500 });
}
