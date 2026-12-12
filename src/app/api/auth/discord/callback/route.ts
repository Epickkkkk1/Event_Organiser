import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { pickUniqueAccountColor } from '@/lib/colors';
import {
  createSessionCookieValue,
  filterAllowedGuilds,
  isDiscordOAuthConfigured,
  isGuildAllowedByApp,
  isSecureRequest,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeNextPath,
} from '@/lib/server/auth';
import { getRepo, reconcilePeerAccountColors } from '@/lib/server/eventService';
import {
  parseCookieValue,
  SESSION_COOKIE_TTL_SECONDS,
  setSessionCookie,
} from '@/lib/server/http';
import type { DiscordGuildSummary } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface DiscordUserResponse {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  discriminator?: string;
}

interface DiscordGuildResponse {
  id: string;
  name: string;
  icon?: string | null;
  permissions?: string;
}

function buildDiscordAvatarUrl(user: DiscordUserResponse): string {
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`;
  }
  if (user.discriminator && user.discriminator !== '0') {
    const idx = Number(user.discriminator) % 5;
    return `https://cdn.discordapp.com/embed/avatars/${Number.isFinite(idx) ? idx : 0}.png`;
  }
  try {
    const idx = Number((BigInt(user.id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
  } catch {
    return 'https://cdn.discordapp.com/embed/avatars/0.png';
  }
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET(req: Request) {
  const reqUrl = new URL(req.url);
  const secure = isSecureRequest(req);

  const redirectAndClearState = (targetPath: string) => {
    const res = NextResponse.redirect(new URL(targetPath, reqUrl.origin));
    res.cookies.set(OAUTH_STATE_COOKIE_NAME, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: 0,
    });
    return res;
  };

  if (!isDiscordOAuthConfigured()) {
    return redirectAndClearState('/account?error=discord_not_configured');
  }

  const oauthError = reqUrl.searchParams.get('error');
  if (oauthError) {
    return redirectAndClearState('/account?error=oauth_denied');
  }

  const code = reqUrl.searchParams.get('code');
  const state = reqUrl.searchParams.get('state');
  const rawStateCookie = parseCookieValue(req, OAUTH_STATE_COOKIE_NAME);

  if (!code || !state || !rawStateCookie) {
    return redirectAndClearState('/account?error=oauth_state_mismatch');
  }

  let parsedState: { state?: unknown; next?: unknown };
  try {
    parsedState = JSON.parse(rawStateCookie) as { state?: unknown; next?: unknown };
  } catch {
    return redirectAndClearState('/account?error=oauth_state_mismatch');
  }

  if (
    typeof parsedState.state !== 'string' ||
    parsedState.state.length === 0 ||
    !safeTimingEqual(parsedState.state, state)
  ) {
    return redirectAndClearState('/account?error=oauth_state_mismatch');
  }

  const safeNext = sanitizeNextPath(typeof parsedState.next === 'string' ? parsedState.next : '/');
  const redirectUri =
    process.env.DISCORD_REDIRECT_URI?.trim() || `${reqUrl.origin}/api/auth/discord/callback`;

  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID!.trim(),
        client_secret: process.env.DISCORD_CLIENT_SECRET!.trim(),
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      const detail = await tokenRes.text().catch(() => '');
      console.error('Discord OAuth token exchange failed:', tokenRes.status, detail.slice(0, 300));
      return redirectAndClearState('/account?error=oauth_token_failed');
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      console.error('Discord OAuth token response missing access_token');
      return redirectAndClearState('/account?error=oauth_token_failed');
    }

    const authHeaders = {
      Authorization: `Bearer ${tokenData.access_token}`,
    };

    const [userRes, guildsRes] = await Promise.all([
      fetch('https://discord.com/api/users/@me', { headers: authHeaders }),
      fetch('https://discord.com/api/users/@me/guilds', { headers: authHeaders }),
    ]);

    if (!userRes.ok || !guildsRes.ok) {
      console.error('Discord OAuth profile/guilds fetch failed:', userRes.status, guildsRes.status);
      return redirectAndClearState('/account?error=oauth_profile_failed');
    }

    const discordUser = (await userRes.json()) as DiscordUserResponse;
    const rawGuilds = (await guildsRes.json()) as DiscordGuildResponse[];

    if (!discordUser?.id || !discordUser?.username || !Array.isArray(rawGuilds)) {
      return redirectAndClearState('/account?error=oauth_profile_failed');
    }

    const guilds: DiscordGuildSummary[] = rawGuilds
      .filter((g) => g && typeof g.id === 'string' && g.id.length > 0)
      .map((g) => ({
        id: g.id,
        name: typeof g.name === 'string' ? g.name : 'Server',
        icon: g.icon ?? null,
        permissions: typeof g.permissions === 'string' ? g.permissions : '0',
      }));

    if (!isGuildAllowedByApp(guilds.map((g) => g.id))) {
      return redirectAndClearState('/account?error=guild_not_allowed');
    }

    const allowedGuilds = filterAllowedGuilds(guilds);
    const avatarUrl = buildDiscordAvatarUrl(discordUser);
    const repo = await getRepo();
    const existingUser = await repo.getUserById(discordUser.id);
    let assignedColor: string | undefined;
    const allowedGuildIds = allowedGuilds.map((g) => g.id);
    if (!existingUser?.default_color) {
      const peers = await repo.listUsersSharingGuilds(
        discordUser.id,
        allowedGuildIds
      );
      const peerColors = peers
        .filter((u) => u.id !== discordUser.id && u.default_color)
        .map((u) => u.default_color!);
      assignedColor = pickUniqueAccountColor(discordUser.id, peerColors);
    }
    await repo.upsertUser({
      id: discordUser.id,
      username: discordUser.username,
      global_name: discordUser.global_name ?? null,
      avatar_url: avatarUrl,
      ...(assignedColor ? { default_color: assignedColor } : {}),
      guilds_json: JSON.stringify(allowedGuilds),
      updated_at: Date.now(),
    });
    await reconcilePeerAccountColors(repo, discordUser.id, allowedGuildIds);

    const signedSession = createSessionCookieValue({
      userId: discordUser.id,
      guilds: [],
      exp: Date.now() + SESSION_COOKIE_TTL_SECONDS * 1000,
    });

    const res = redirectAndClearState(safeNext);
    setSessionCookie(res, signedSession, secure);
    return res;
  } catch (err) {
    console.error('Discord OAuth callback error:', err);
    return redirectAndClearState('/account?error=oauth_failed');
  }
}
