import { NextResponse } from 'next/server';
import { normalizeHexColor } from '@/lib/colors';
import {
  filterAllowedGuilds,
  getSessionFromRequest,
  isDevAuthEnabled,
  isDiscordOAuthConfigured,
  parseUserGuildsJson,
} from '@/lib/server/auth';
import {
  ensureUserAccountColor,
  getRepo,
  ServiceError,
  toUserDTO,
} from '@/lib/server/eventService';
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
        const dbGuilds = parseUserGuildsJson(row.guilds_json);
        if (dbGuilds.length > 0) {
          guilds = dbGuilds;
        }
        const allowedGuildIds = filterAllowedGuilds(guilds).map((g) => g.id);
        if (!row.default_color || !row.default_color.trim()) {
          const assigned = await ensureUserAccountColor(repo, row, allowedGuildIds);
          user = toUserDTO({ ...row, default_color: assigned });
        } else {
          user = toUserDTO(row);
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

    if (!rawColor || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(rawColor)) {
      throw new ServiceError(400, 'INVALID_COLOR', 'defaultColor must be a valid hex color');
    }

    const normalizedColor = normalizeHexColor(rawColor);
    const repo = await getRepo();
    const existing = await repo.getUserById(session.userId);
    if (!existing) {
      throw new ServiceError(401, 'UNAUTHENTICATED', 'User profile not found; please sign in again');
    }

    const now = Date.now();
    await repo.updateUserDefaultColor(session.userId, normalizedColor, now);
    const affectedEventIds = await repo.updateParticipantColorByDiscordUser(
      session.userId,
      normalizedColor,
      now
    );
    await Promise.all(affectedEventIds.map((eid) => repo.notifyEventUpdated(eid)));
    const updated = await repo.getUserById(session.userId);

    return NextResponse.json({ user: updated ? toUserDTO(updated) : toUserDTO(existing) });
  } catch (err) {
    return handleRouteError(err);
  }
}
