import { nanoid } from 'nanoid';
import { NextResponse } from 'next/server';
import { diffDays } from '@/lib/dates';
import {
  getAllUserBusyBlocksIncludingEvents,
  getRepo,
  removeSyncedEventBusyBlock,
  resolveSessionGuilds,
  ServiceError,
  toUserBusyBlockDTO,
} from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val: string): boolean {
  if (!ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export async function GET(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const guilds = await resolveSessionGuilds(session);
    const busyBlocks = await getAllUserBusyBlocksIncludingEvents(
      session.userId,
      guilds.map((g) => g.id)
    );
    return NextResponse.json({
      busyBlocks,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const body = (await req.json()) as {
      dateStart?: unknown;
      dateEnd?: unknown;
      startMin?: unknown;
      endMin?: unknown;
      label?: unknown;
      isPublicLabel?: unknown;
    };

    const dateStart = typeof body?.dateStart === 'string' ? body.dateStart.trim() : '';
    const dateEndRaw = typeof body?.dateEnd === 'string' ? body.dateEnd.trim() : '';
    const dateEnd = dateEndRaw || dateStart;

    if (!isValidIsoDate(dateStart) || !isValidIsoDate(dateEnd)) {
      throw new ServiceError(400, 'INVALID_DATE', 'dateStart and dateEnd must be YYYY-MM-DD');
    }
    const span = diffDays(dateStart, dateEnd);
    if (span < 0 || span > 90) {
      throw new ServiceError(400, 'INVALID_DATE_RANGE', 'Date range must be 1 to 90 days');
    }

    let startMin: number | null = null;
    let endMin: number | null = null;
    if (body?.startMin !== null && body?.startMin !== undefined && body?.endMin !== null && body?.endMin !== undefined) {
      const s = Number(body.startMin);
      const e = Number(body.endMin);
      if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e > 1440 || e <= s) {
        throw new ServiceError(400, 'INVALID_TIME_RANGE', 'startMin and endMin must be within 0..1440 with endMin > startMin');
      }
      startMin = Math.round(s);
      endMin = Math.round(e);
    } else if (
      (body?.startMin !== null && body?.startMin !== undefined) ||
      (body?.endMin !== null && body?.endMin !== undefined)
    ) {
      throw new ServiceError(400, 'INVALID_TIME_RANGE', 'Both startMin and endMin must be provided together');
    }

    const repo = await getRepo();
    const user = await repo.getUserById(session.userId);
    if (!user) {
      throw new ServiceError(401, 'UNAUTHENTICATED', 'User profile not found; please sign in again');
    }

    const label = typeof body?.label === 'string' ? body.label.trim().slice(0, 60) : '';
    const inserted = await repo.insertUserBusyBlock({
      id: nanoid(10),
      user_id: session.userId,
      date_start: dateStart,
      date_end: dateEnd,
      start_min: startMin,
      end_min: endMin,
      label,
      is_public_label: body?.isPublicLabel ? 1 : 0,
      created_at: Date.now(),
    });

    const guilds = await resolveSessionGuilds(session);
    const busyBlocks = await getAllUserBusyBlocksIncludingEvents(
      session.userId,
      guilds.map((g) => g.id)
    );
    return NextResponse.json(
      {
        busyBlock: toUserBusyBlockDTO(inserted),
        busyBlocks,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const url = new URL(req.url);
    let blockId = url.searchParams.get('id')?.trim() || '';

    if (!blockId) {
      try {
        const body = (await req.json()) as { id?: unknown };
        if (typeof body?.id === 'string') blockId = body.id.trim();
      } catch {
        // ignore missing body
      }
    }

    if (!blockId) {
      throw new ServiceError(400, 'MISSING_BLOCK_ID', 'Busy block id is required');
    }

    await removeSyncedEventBusyBlock(session.userId, blockId);
    const guilds = await resolveSessionGuilds(session);
    const busyBlocks = await getAllUserBusyBlocksIncludingEvents(
      session.userId,
      guilds.map((g) => g.id)
    );
    return NextResponse.json({
      ok: true,
      busyBlocks,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
