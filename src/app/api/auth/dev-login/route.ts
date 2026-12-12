import { NextResponse } from 'next/server';
import { isValidHexColor, normalizeHexColor, pickUniqueAccountColor } from '@/lib/colors';
import { createSessionCookieValue, isDevAuthEnabled, isSecureRequest } from '@/lib/server/auth';
import { getRepo, reconcilePeerAccountColors, toUserDTO } from '@/lib/server/eventService';
import {
  handleRouteError,
  SESSION_COOKIE_TTL_SECONDS,
  setSessionCookie,
} from '@/lib/server/http';
import type { DiscordGuildSummary } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DevPersona = 'host' | 'member1' | 'member2';

const DEV_PERSONAS: Record<
  DevPersona,
  { id: string; username: string; globalName: string; defaultColor: string }
> = {
  host: {
    id: 'dev-host-1',
    username: 'alex_host',
    globalName: 'Alex (Host)',
    defaultColor: '#3b82f6',
  },
  member1: {
    id: 'dev-member-1',
    username: 'jamie',
    globalName: 'Jamie',
    defaultColor: '#10b981',
  },
  member2: {
    id: 'dev-member-2',
    username: 'sam',
    globalName: 'Sam',
    defaultColor: '#f59e0b',
  },
};

const DEV_GUILDS: DiscordGuildSummary[] = [
  {
    id: 'dev-guild-1',
    name: 'SyncSlot Dev Server',
    icon: null,
    permissions: '0',
  },
];

export async function POST(req: Request) {
  try {
    if (!isDevAuthEnabled()) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }

    let body: { persona?: unknown; customName?: unknown } = {};
    try {
      body = (await req.json()) as { persona?: unknown; customName?: unknown };
    } catch {
      body = {};
    }

    const customName = typeof body.customName === 'string' ? body.customName.trim().slice(0, 40) : '';
    const personaKey: DevPersona =
      body.persona === 'member1' || body.persona === 'member2' || body.persona === 'host'
        ? body.persona
        : 'host';

    let target: { id: string; username: string; globalName: string; defaultColor: string };
    if (customName) {
      const slug =
        customName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'user';
      target = {
        id: `dev-custom-${slug}`,
        username: slug,
        globalName: customName,
        defaultColor: '#8b5cf6',
      };
    } else {
      target = DEV_PERSONAS[personaKey];
    }

    const repo = await getRepo();
    const existing = await repo.getUserById(target.id);
    const now = Date.now();
    let initialColor: string | undefined;
    if (!existing) {
      const peers = await repo.listUsersSharingGuilds(
        target.id,
        DEV_GUILDS.map((g) => g.id)
      );
      const taken = new Set(
        peers
          .filter((u) => u.id !== target.id && isValidHexColor(u.default_color))
          .map((u) => normalizeHexColor(u.default_color!))
      );
      initialColor = taken.has(normalizeHexColor(target.defaultColor))
        ? pickUniqueAccountColor(target.id, taken)
        : target.defaultColor;
    }
    const userRow = await repo.upsertUser({
      id: target.id,
      username: target.username,
      global_name: target.globalName,
      avatar_url: null,
      default_color: existing ? undefined : initialColor,
      guilds_json: JSON.stringify(DEV_GUILDS),
      created_at: existing?.created_at ?? now,
      updated_at: now,
    });
    await reconcilePeerAccountColors(
      repo,
      userRow.id,
      DEV_GUILDS.map((g) => g.id)
    );
    const freshRow = (await repo.getUserById(userRow.id)) ?? userRow;

    const signedSession = createSessionCookieValue({
      userId: freshRow.id,
      guilds: [],
      exp: now + SESSION_COOKIE_TTL_SECONDS * 1000,
    });

    const res = NextResponse.json({
      user: toUserDTO(freshRow),
      guilds: DEV_GUILDS,
    });
    setSessionCookie(res, signedSession, isSecureRequest(req));
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
