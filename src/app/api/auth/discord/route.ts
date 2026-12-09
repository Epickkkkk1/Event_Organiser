import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  isDiscordOAuthConfigured,
  isSecureRequest,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeNextPath,
} from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const reqUrl = new URL(req.url);

  if (!isDiscordOAuthConfigured()) {
    return NextResponse.redirect(new URL('/account?error=discord_not_configured', reqUrl.origin));
  }

  const nextPath = sanitizeNextPath(reqUrl.searchParams.get('next'));
  const state = crypto.randomBytes(24).toString('base64url');
  const redirectUri =
    process.env.DISCORD_REDIRECT_URI?.trim() || `${reqUrl.origin}/api/auth/discord/callback`;

  const authUrl = new URL('https://discord.com/oauth2/authorize');
  authUrl.searchParams.set('client_id', process.env.DISCORD_CLIENT_ID!.trim());
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'identify guilds');
  authUrl.searchParams.set('state', state);

  const res = NextResponse.redirect(authUrl.toString());
  res.cookies.set(OAUTH_STATE_COOKIE_NAME, JSON.stringify({ state, next: nextPath }), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isSecureRequest(req),
    maxAge: 600,
  });

  return res;
}
