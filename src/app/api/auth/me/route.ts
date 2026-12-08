import { NextResponse } from 'next/server';
import {
  filterAllowedGuilds,
  getSessionFromRequest,
  isDevAuthEnabled,
  isDiscordOAuthConfigured,
  parseUserGuildsJson,
} from '@/lib/server/auth';
import { getRepo, ServiceError, toUserDTO } from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';
import type { AuthMeDTO } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const session = getSessionFromRequest(req);
    let user: AuthMeDTO['user'] = null;
    let guilds: AuthMeDTO['guilds'] = session?.guilds ?? [];

    if (session) {
      const repo = await getRepo();
      const row = await repo.getUserById(session.userId);
      if (row) {
        user = toUserDTO(row);
        const dbGuilds = parseUserGuildsJson(row.guilds_json);
        if (dbGuilds.length > 0) {
          guilds = dbGuilds;
        }
      }
    }

    const payload: AuthMeDTO = {
      user,
      guilds: filterAllowedGuilds(guilds),
      discordConfigured: isDiscordOAuthConfigured(),
      devAuthEnabled: isDevAuthEnabled(),
    };
    return NextResponse.json(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const body = (await req.json()) as { defaultColor?: unknown };
    const rawColor = typeof body?.defaultColor === 'string' ? body.defaultColor.trim() : '';

    if (!rawColor || rawColor.length > 32 || !/^#[0-9a-fA-F]{3,8}$/.test(rawColor)) {
      throw new ServiceError(400, 'INVALID_COLOR', 'defaultColor must be a valid hex color');
    }

    const repo = await getRepo();
    const existing = await repo.getUserById(session.userId);
    if (!existing) {
      throw new ServiceError(401, 'UNAUTHENTICATED', 'User profile not found; please sign in again');
    }

    await repo.updateUserDefaultColor(session.userId, rawColor, Date.now());
    const updated = await repo.getUserById(session.userId);

    return NextResponse.json({ user: updated ? toUserDTO(updated) : toUserDTO(existing) });
  } catch (err) {
    return handleRouteError(err);
  }
}
