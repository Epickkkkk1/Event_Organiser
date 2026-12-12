import { NextResponse } from 'next/server';
import { pickUniqueAccountColor } from '@/lib/colors';
import {
  createSessionCookieValue,
  filterAllowedGuilds,
  isDiscordOAuthConfigured,
  isGuildAllowedByApp,
  isSecureRequest,
  SESSION_COOKIE_NAME,
} from '@/lib/server/auth';
import { buildDiscordAvatarUrl } from '@/lib/server/discordApi';
import {
  getRepo,
  reconcilePeerAccountColors,
  ServiceError,
  toUserDTO,
} from '@/lib/server/eventService';
import {
  handleRouteError,
  readOptionalJsonBody,
  SESSION_COOKIE_TTL_SECONDS,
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

export async function POST(req: Request) {
  try {
    if (!isDiscordOAuthConfigured()) {
      throw new ServiceError(
        503,
        'DISCORD_NOT_CONFIGURED',
        'DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET must be configured'
      );
    }

    const body = await readOptionalJsonBody(req);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) {
      throw new ServiceError(400, 'MISSING_CODE', 'Discord authorization code is required');
    }

    const tokenParams = new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID!.trim(),
      client_secret: process.env.DISCORD_CLIENT_SECRET!.trim(),
      grant_type: 'authorization_code',
      code,
    });
    const activityRedirect = process.env.DISCORD_ACTIVITY_REDIRECT_URI?.trim();
    if (activityRedirect) {
      tokenParams.set('redirect_uri', activityRedirect);
    }

    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: tokenParams,
    });

    if (!tokenRes.ok) {
      const detail = await tokenRes.text().catch(() => '');
      console.error(
        'Discord Activity OAuth token exchange failed:',
        tokenRes.status,
        detail.slice(0, 300)
      );
      throw new ServiceError(
        401,
        'OAUTH_TOKEN_FAILED',
        'Failed to exchange Discord Activity authorization code'
      );
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      throw new ServiceError(
        401,
        'OAUTH_TOKEN_FAILED',
        'Discord OAuth response missing access_token'
      );
    }

    const authHeaders = {
      Authorization: `Bearer ${tokenData.access_token}`,
    };

    const [userRes, guildsRes] = await Promise.all([
      fetch('https://discord.com/api/users/@me', { headers: authHeaders }),
      fetch('https://discord.com/api/users/@me/guilds', { headers: authHeaders }),
    ]);

    if (!userRes.ok || !guildsRes.ok) {
      throw new ServiceError(
        502,
        'OAUTH_PROFILE_FAILED',
        'Failed to fetch Discord user profile or guilds'
      );
    }

    const discordUser = (await userRes.json()) as DiscordUserResponse;
    const rawGuilds = (await guildsRes.json()) as DiscordGuildResponse[];

    if (!discordUser?.id || !discordUser?.username || !Array.isArray(rawGuilds)) {
      throw new ServiceError(502, 'OAUTH_PROFILE_FAILED', 'Invalid Discord profile payload');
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
      throw new ServiceError(
        403,
        'GUILD_RESTRICTED',
        'Your Discord account is not a member of an allowed server'
      );
    }

    const allowedGuilds = filterAllowedGuilds(guilds);
    const allowedGuildIds = allowedGuilds.map((g) => g.id);
    const avatarUrl = buildDiscordAvatarUrl(discordUser);
    const repo = await getRepo();
    const existingUser = await repo.getUserById(discordUser.id);
    let assignedColor: string | undefined;
    if (!existingUser?.default_color) {
      const peers = await repo.listUsersSharingGuilds(discordUser.id, allowedGuildIds);
      const peerColors = peers
        .filter((u) => u.id !== discordUser.id && u.default_color)
        .map((u) => u.default_color!);
      assignedColor = pickUniqueAccountColor(discordUser.id, peerColors);
    }

    const now = Date.now();
    await repo.upsertUser({
      id: discordUser.id,
      username: discordUser.username,
      global_name: discordUser.global_name ?? null,
      avatar_url: avatarUrl,
      ...(assignedColor ? { default_color: assignedColor } : {}),
      guilds_json: JSON.stringify(allowedGuilds),
      updated_at: now,
    });

    const { users: reconciled, takenByOthers } = await reconcilePeerAccountColors(
      repo,
      discordUser.id,
      allowedGuildIds
    );
    const selfRow =
      reconciled.find((u) => u.id === discordUser.id) ??
      (await repo.getUserById(discordUser.id));

    const signedSession = createSessionCookieValue({
      userId: discordUser.id,
      guilds: [],
      exp: now + SESSION_COOKIE_TTL_SECONDS * 1000,
    });

    const res = NextResponse.json({
      accessToken: tokenData.access_token,
      sessionToken: signedSession,
      user: selfRow ? toUserDTO(selfRow) : null,
      guilds: allowedGuilds,
      takenColors: takenByOthers,
    });

    const secure = isSecureRequest(req);
    res.cookies.set(SESSION_COOKIE_NAME, signedSession, {
      httpOnly: true,
      sameSite: secure ? 'none' : 'lax',
      path: '/',
      secure,
      ...(secure ? { partitioned: true } : {}),
      maxAge: SESSION_COOKIE_TTL_SECONDS,
    });

    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
