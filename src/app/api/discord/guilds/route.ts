import { NextResponse } from 'next/server';
import {
  isDiscordBotConfigured,
  listBotGuilds,
  listGuildChannels,
} from '@/lib/server/discordApi';
import { resolveSessionGuilds } from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const session = requireSessionFromRequest(req);

    if (!isDiscordBotConfigured()) {
      return NextResponse.json({ botConfigured: false, guilds: [] });
    }

    const [botGuilds, userGuilds] = await Promise.all([
      listBotGuilds(),
      resolveSessionGuilds(session),
    ]);
    const botGuildIds = new Set(botGuilds.map((g) => g.id));
    const mutualGuilds = userGuilds.filter((g) => botGuildIds.has(g.id));

    const guilds = await Promise.all(
      mutualGuilds.map(async (g) => {
        try {
          const { textChannels, voiceChannels } = await listGuildChannels(g.id);
          return {
            id: g.id,
            name: g.name,
            icon: g.icon ?? null,
            textChannels,
            voiceChannels,
          };
        } catch {
          return {
            id: g.id,
            name: g.name,
            icon: g.icon ?? null,
            textChannels: [],
            voiceChannels: [],
          };
        }
      })
    );

    return NextResponse.json({ botConfigured: true, guilds });
  } catch (err) {
    return handleRouteError(err);
  }
}
