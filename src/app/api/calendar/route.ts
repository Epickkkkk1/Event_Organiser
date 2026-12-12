import { NextResponse } from 'next/server';
import { PRESET_COLORS } from '@/lib/colors';
import { getTodayDateStr } from '@/lib/dates';
import { isDiscordBotConfigured } from '@/lib/server/discordApi';
import {
  getConfirmedEventBusyBlocksByUser,
  getRepo,
  reconcilePeerAccountColors,
  resolveSessionGuilds,
  syncDiscordInterestedUsers,
  toUserBusyBlockDTO,
  toUserRoutineDTO,
} from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';
import type { UserBusyBlockRow, UserRoutineRow } from '@/lib/server/repoTypes';
import type {
  CommunityCalendarMemberDTO,
  CommunityCalendarResponseDTO,
  ConfirmedWindow,
} from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function resolveMonthRange(rawMonth: string | null): {
  month: string;
  monthStart: string;
  monthEnd: string;
} {
  let year: number;
  let monthNum: number;

  if (rawMonth && /^\d{4}-\d{2}$/.test(rawMonth)) {
    const [y, m] = rawMonth.split('-').map(Number);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      year = y;
      monthNum = m;
    } else {
      const today = getTodayDateStr();
      const [ty, tm] = today.split('-').map(Number);
      year = ty;
      monthNum = tm;
    }
  } else {
    const today = getTodayDateStr();
    const [ty, tm] = today.split('-').map(Number);
    year = ty;
    monthNum = tm;
  }

  const mm = String(monthNum).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  return {
    month: `${year}-${mm}`,
    monthStart: `${year}-${mm}-01`,
    monthEnd: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export async function GET(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const url = new URL(req.url);
    const { month, monthStart, monthEnd } = resolveMonthRange(url.searchParams.get('month'));

    const repo = await getRepo();
    const guilds = await resolveSessionGuilds(session);
    const guildIds = guilds.map((g) => g.id);

    if (isDiscordBotConfigured()) {
      const viewerEvents = await repo.listEventsForUser(session.userId, guildIds);
      const linkedConfirmed = viewerEvents.filter((ev) => {
        if (
          ev.status !== 'confirmed' ||
          !ev.discord_guild_id ||
          !ev.discord_scheduled_event_id ||
          !ev.confirmed_json
        ) {
          return false;
        }
        try {
          const parsed = JSON.parse(ev.confirmed_json) as ConfirmedWindow | null;
          if (!parsed?.dateStart || !parsed?.dateEnd) return false;
          return parsed.dateEnd >= monthStart && parsed.dateStart <= monthEnd;
        } catch {
          return false;
        }
      });

      if (linkedConfirmed.length > 0) {
        await Promise.all(
          linkedConfirmed.map((ev) => syncDiscordInterestedUsers(ev.id, { silent: true }))
        );
      }
    }

    const { users: userRows } = await reconcilePeerAccountColors(
      repo,
      session.userId,
      guildIds
    );

    const userIds = userRows.map((u) => u.id);
    const [allRoutines, allBusyBlocks] = await Promise.all([
      repo.getUserRoutinesByUserIds(userIds),
      repo.getUserBusyBlocksByUserIds(userIds),
    ]);

    const routinesByUser = new Map<string, UserRoutineRow[]>();
    for (const r of allRoutines) {
      if (!routinesByUser.has(r.user_id)) routinesByUser.set(r.user_id, []);
      routinesByUser.get(r.user_id)!.push(r);
    }

    const allManualBlocksByUser = new Map<string, UserBusyBlockRow[]>();
    const blocksByUser = new Map<string, UserBusyBlockRow[]>();
    for (const b of allBusyBlocks) {
      if (!allManualBlocksByUser.has(b.user_id)) allManualBlocksByUser.set(b.user_id, []);
      allManualBlocksByUser.get(b.user_id)!.push(b);

      if (b.date_end < monthStart || b.date_start > monthEnd) continue;
      if (!blocksByUser.has(b.user_id)) blocksByUser.set(b.user_id, []);
      blocksByUser.get(b.user_id)!.push(b);
    }

    const confirmedBlocksByUser = await getConfirmedEventBusyBlocksByUser({
      repo,
      userIds,
      rangeStart: monthStart,
      rangeEnd: monthEnd,
      viewerUserId: session.userId,
      viewerGuildIds: guildIds,
      manualBusyBlocksByUser: allManualBlocksByUser,
    });

    const members: CommunityCalendarMemberDTO[] = userRows.map((u, idx) => {
      const isSelf = u.id === session.userId;
      const userRoutines = (routinesByUser.get(u.id) || [])
        .filter((r) => r.enabled === 1)
        .map((r) => ({
          ...toUserRoutineDTO(r),
          label: isSelf || r.is_public_label === 1 ? r.label : '',
        }));

      const manualBlocks = (blocksByUser.get(u.id) || []).map((b) => ({
        ...toUserBusyBlockDTO(b),
        label: isSelf || b.is_public_label === 1 ? b.label : '',
        source: 'manual' as const,
      }));
      const confirmedBlocks = confirmedBlocksByUser.get(u.id) || [];

      return {
        id: u.id,
        name: (u.global_name || u.username).trim(),
        username: u.username,
        avatarUrl: u.avatar_url,
        color: u.default_color || PRESET_COLORS[idx % PRESET_COLORS.length],
        routines: userRoutines,
        busyBlocks: [...manualBlocks, ...confirmedBlocks],
      };
    });

    // Put current viewer first so they're easy to spot in member chips & bars
    members.sort((a, b) => {
      if (a.id === session.userId) return -1;
      if (b.id === session.userId) return 1;
      return a.name.localeCompare(b.name);
    });

    const payload: CommunityCalendarResponseDTO = {
      month,
      viewerUserId: session.userId,
      members,
    };

    return NextResponse.json(payload);
  } catch (err) {
    return handleRouteError(err);
  }
}
