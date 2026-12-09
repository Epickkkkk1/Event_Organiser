import { nanoid } from 'nanoid';
import { NextResponse } from 'next/server';
import {
  getRepo,
  saveUserRoutines,
  ServiceError,
  toUserRoutineDTO,
} from '@/lib/server/eventService';
import { handleRouteError, requireSessionFromRequest } from '@/lib/server/http';
import type { UserRoutineRow } from '@/lib/server/repoTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RoutineInput {
  id?: unknown;
  label?: unknown;
  days?: unknown;
  startMin?: unknown;
  endMin?: unknown;
  isPublicLabel?: unknown;
  enabled?: unknown;
  exceptions?: unknown;
  startDate?: unknown;
  endDate?: unknown;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseOptionalIsoDate(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  if (typeof val !== 'string') {
    throw new ServiceError(
      400,
      'INVALID_ROUTINE_DATE_RANGE',
      'Routine startDate and endDate must be valid YYYY-MM-DD dates'
    );
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (!ISO_DATE_RE.test(trimmed)) {
    throw new ServiceError(
      400,
      'INVALID_ROUTINE_DATE_RANGE',
      'Routine startDate and endDate must be valid YYYY-MM-DD dates'
    );
  }
  return trimmed;
}

export async function GET(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const repo = await getRepo();
    const rows = await repo.getUserRoutines(session.userId);
    return NextResponse.json({
      routines: rows.map(toUserRoutineDTO),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const session = requireSessionFromRequest(req);
    const body = (await req.json()) as { routines?: unknown };

    if (!Array.isArray(body?.routines)) {
      throw new ServiceError(400, 'INVALID_ROUTINES', 'routines must be an array');
    }

    const repo = await getRepo();
    const user = await repo.getUserById(session.userId);
    if (!user) {
      throw new ServiceError(401, 'UNAUTHENTICATED', 'User profile not found; please sign in again');
    }

    const now = Date.now();
    const rows: UserRoutineRow[] = body.routines.map((raw, idx) => {
      if (!raw || typeof raw !== 'object') {
        throw new ServiceError(400, 'INVALID_ROUTINE_ITEM', 'Each routine must be an object');
      }
      const item = raw as RoutineInput;
      const label = typeof item.label === 'string' ? item.label.trim().slice(0, 60) : '';
      const days = Array.isArray(item.days)
        ? [...new Set(item.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
        : [];
      const startMin = Number(item.startMin ?? 540);
      const endMin = Number(item.endMin ?? 1080);

      if (
        !Number.isFinite(startMin) ||
        !Number.isFinite(endMin) ||
        startMin < 0 ||
        endMin > 1440 ||
        endMin <= startMin
      ) {
        throw new ServiceError(400, 'INVALID_ROUTINE_TIME', 'Routine startMin and endMin must be valid minutes within 0..1440');
      }

      const id =
        typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim().slice(0, 64)
          : nanoid(10);

      const exceptions = Array.isArray(item.exceptions)
        ? [
            ...new Set(
              item.exceptions
                .filter((d): d is string => typeof d === 'string')
                .map((d) => d.trim())
                .filter((d) => ISO_DATE_RE.test(d))
            ),
          ].sort()
        : [];

      const startDate = parseOptionalIsoDate(item.startDate);
      const endDate = parseOptionalIsoDate(item.endDate);
      if (startDate && endDate && endDate < startDate) {
        throw new ServiceError(
          400,
          'INVALID_ROUTINE_DATE_RANGE',
          'Routine endDate must be on or after startDate'
        );
      }

      return {
        id,
        user_id: session.userId,
        label,
        days_json: JSON.stringify(days),
        start_min: Math.round(startMin),
        end_min: Math.round(endMin),
        is_public_label: item.isPublicLabel ? 1 : 0,
        enabled: item.enabled !== false ? 1 : 0,
        exceptions_json: JSON.stringify(exceptions),
        start_date: startDate,
        end_date: endDate,
        created_at: now + idx,
      };
    });

    const saved = await saveUserRoutines(session.userId, rows);
    return NextResponse.json({
      routines: saved.map(toUserRoutineDTO),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
