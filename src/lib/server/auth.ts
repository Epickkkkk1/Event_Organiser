import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import type { DiscordGuildSummary } from '../types';

export const SESSION_COOKIE_NAME = 'syncslot_session';
export const OAUTH_STATE_COOKIE_NAME = 'syncslot_oauth_state';

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    /[\r\n]/.test(trimmed)
  ) {
    return '/';
  }
  return trimmed;
}

const DEV_INSECURE_SESSION_SECRET = 'dev-insecure-session-secret-change-me';
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SessionPayload {
  userId: string;
  guilds: DiscordGuildSummary[];
  exp: number;
}

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function verifyHostToken(hostTokenHash: string, rawToken: string | null | undefined): boolean {
  if (!rawToken || !hostTokenHash) return false;
  return sha256(rawToken) === hostTokenHash;
}

export function parseTokenHashes(editTokensJson: string): string[] {
  try {
    const parsed = JSON.parse(editTokensJson);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function verifyParticipantToken(editTokensJson: string, rawToken: string | null | undefined): boolean {
  if (!rawToken) return false;
  const target = sha256(rawToken);
  return parseTokenHashes(editTokensJson).includes(target);
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET;
  if (configured && configured.length > 0) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET environment variable must be set in production');
  }
  return DEV_INSECURE_SESSION_SECRET;
}

function signEncodedPayload(encodedPayload: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(encodedPayload).digest();
}

export function createSessionCookieValue(
  payload: Omit<SessionPayload, 'exp' | 'guilds'> & { guilds?: DiscordGuildSummary[]; exp?: number }
): string {
  const secret = getSessionSecret();
  const fullPayload: SessionPayload = {
    userId: payload.userId,
    guilds: Array.isArray(payload.guilds) ? payload.guilds : [],
    exp: payload.exp ?? Date.now() + DEFAULT_SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = signEncodedPayload(encoded, secret).toString('base64url');
  return `${encoded}.${sig}`;
}

export function parseUserGuildsJson(raw: string | null | undefined): DiscordGuildSummary[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidGuildSummary).map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon ?? null,
      permissions: g.permissions,
    }));
  } catch {
    return [];
  }
}

export function isSecureRequest(req: Request): boolean {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto) {
    return forwardedProto === 'https';
  }
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return process.env.NODE_ENV === 'production';
  }
}

function isValidGuildSummary(item: unknown): item is DiscordGuildSummary {
  if (!item || typeof item !== 'object') return false;
  const g = item as Record<string, unknown>;
  return (
    typeof g.id === 'string' &&
    g.id.length > 0 &&
    typeof g.name === 'string' &&
    (g.icon === null || g.icon === undefined || typeof g.icon === 'string') &&
    typeof g.permissions === 'string'
  );
}

export function parseSessionCookieValue(value: string | null | undefined): SessionPayload | null {
  if (!value || typeof value !== 'string') return null;
  const dotIdx = value.indexOf('.');
  if (dotIdx <= 0 || dotIdx === value.length - 1) return null;

  const encoded = value.slice(0, dotIdx);
  const sigPart = value.slice(dotIdx + 1);
  if (!encoded || !sigPart || sigPart.includes('.')) return null;

  const secret = getSessionSecret();
  const expectedSig = signEncodedPayload(encoded, secret);
  const providedSig = Buffer.from(sigPart, 'base64url');

  if (providedSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    if (
      typeof parsed.userId !== 'string' ||
      parsed.userId.length === 0 ||
      !Array.isArray(parsed.guilds) ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    const guilds: DiscordGuildSummary[] = parsed.guilds.filter(isValidGuildSummary).map((g) => ({
      id: g.id,
      name: g.name,
      icon: g.icon ?? null,
      permissions: g.permissions,
    }));
    return {
      userId: parsed.userId,
      guilds,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function getSessionFromRequest(req: Request): SessionPayload | null {
  const cookieHeader = req.headers.get('cookie');
  if (cookieHeader) {
    const pairs = cookieHeader.split(';');
    for (const pair of pairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      if (name !== SESSION_COOKIE_NAME) continue;
      let rawValue = pair.slice(eqIdx + 1).trim();
      try {
        rawValue = decodeURIComponent(rawValue);
      } catch {
        // keep rawValue if not URL-encoded
      }
      const parsedCookie = parseSessionCookieValue(rawValue);
      if (parsedCookie) return parsedCookie;
    }
  }

  const authHeader = req.headers.get('authorization');
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1]) {
      return parseSessionCookieValue(match[1].trim());
    }
  }

  return null;
}

export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return parseSessionCookieValue(value);
}

export function isDiscordOAuthConfigured(): boolean {
  return Boolean(process.env.DISCORD_CLIENT_ID?.trim() && process.env.DISCORD_CLIENT_SECRET?.trim());
}

export function isDevAuthEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  if (process.env.ENABLE_DEV_AUTH === 'false') return false;
  if (process.env.ENABLE_DEV_AUTH === 'true') return true;
  return !isDiscordOAuthConfigured();
}

export function getAllowedGuildIds(): string[] {
  const raw = process.env.DISCORD_ALLOWED_GUILD_IDS;
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

export function isGuildAllowedByApp(userGuildIds: string[]): boolean {
  const allowed = getAllowedGuildIds();
  if (allowed.length === 0) return true;
  const userSet = new Set(userGuildIds);
  return allowed.some((id) => userSet.has(id));
}

export function filterAllowedGuilds<T extends { id: string }>(guilds: T[]): T[] {
  const allowed = getAllowedGuildIds();
  if (allowed.length === 0) return guilds;
  const allowedSet = new Set(allowed);
  return guilds.filter((g) => allowedSet.has(g.id));
}
