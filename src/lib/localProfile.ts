import type { Lang, RecentEvent, SavedRoutine, ThemeMode } from './types';

const PROFILE_KEY = 'syncslot_profile_v1';
const ROUTINES_KEY = 'syncslot_saved_routines_v1';
const RECENT_KEY = 'syncslot_recent_events_v1';
const CREDS_KEY = 'syncslot_event_creds_v1';

export interface StoredProfile {
  name: string;
  color: string;
  lang: Lang;
  theme: ThemeMode;
}

export interface EventCredentials {
  participantId?: string;
  participantToken?: string;
  hostToken?: string;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

export function loadStoredProfile(): Partial<StoredProfile> {
  return readJson<Partial<StoredProfile>>(PROFILE_KEY, {});
}

export function saveStoredProfile(patch: Partial<StoredProfile>): void {
  const current = loadStoredProfile();
  writeJson(PROFILE_KEY, { ...current, ...patch });
}

export function loadSavedRoutines(): SavedRoutine[] {
  const list = readJson<SavedRoutine[]>(ROUTINES_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveRoutines(routines: SavedRoutine[]): void {
  writeJson(ROUTINES_KEY, routines);
}

export function loadRecentEvents(): RecentEvent[] {
  const list = readJson<RecentEvent[]>(RECENT_KEY, []);
  if (!Array.isArray(list)) return [];
  return list.sort((a, b) => b.visitedAt - a.visitedAt);
}

export function recordRecentEvent(item: RecentEvent): void {
  const list = loadRecentEvents().filter((e) => e.id !== item.id);
  list.unshift(item);
  writeJson(RECENT_KEY, list.slice(0, 20));
}

export function loadEventCreds(eventId: string): EventCredentials {
  const all = readJson<Record<string, EventCredentials>>(CREDS_KEY, {});
  return all[eventId] || {};
}

export function saveEventCreds(eventId: string, patch: Partial<EventCredentials>): EventCredentials {
  const all = readJson<Record<string, EventCredentials>>(CREDS_KEY, {});
  const next = { ...(all[eventId] || {}), ...patch };
  all[eventId] = next;
  writeJson(CREDS_KEY, all);
  return next;
}
