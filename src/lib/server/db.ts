import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

declare global {
  var __eventDb: DatabaseSync | undefined;
  var __eventDbPath: string | undefined;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  host_token_hash TEXT NOT NULL,
  host_participant_id TEXT NOT NULL,
  title TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('dateOnly', 'timeSlot')),
  status TEXT NOT NULL DEFAULT 'polling' CHECK(status IN ('polling', 'confirmed')),
  search_start TEXT NOT NULL,
  search_end TEXT NOT NULL,
  day_start_min INTEGER NOT NULL DEFAULT 540,
  day_end_min INTEGER NOT NULL DEFAULT 1320,
  duration_mode TEXT NOT NULL DEFAULT 'fixed' CHECK(duration_mode IN ('fixed', 'flexible')),
  duration_value INTEGER NOT NULL DEFAULT 1,
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  deadline TEXT,
  view_mode_override TEXT CHECK(view_mode_override IN ('bars', 'heatmap') OR view_mode_override IS NULL),
  confirmed_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'responded')),
  required_by_host INTEGER NOT NULL DEFAULT 0,
  pin_hash TEXT,
  edit_tokens_json TEXT NOT NULL DEFAULT '[]',
  manual_busy_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_participants_event ON participants(event_id);

CREATE TABLE IF NOT EXISTS recurring_rules (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  days_json TEXT NOT NULL,
  start_min INTEGER NOT NULL DEFAULT 540,
  end_min INTEGER NOT NULL DEFAULT 1080,
  is_public_label INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  exceptions_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rules_participant ON recurring_rules(participant_id);
`;

export function getDb(): DatabaseSync {
  const dbPath = process.env.EVENTS_DB_PATH || path.join(process.cwd(), 'data', 'events.db');

  if (globalThis.__eventDb && globalThis.__eventDbPath === dbPath) {
    return globalThis.__eventDb;
  }

  if (globalThis.__eventDb) {
    try {
      globalThis.__eventDb.close();
    } catch {
      // Ignore close error
    }
  }

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);

  globalThis.__eventDb = db;
  globalThis.__eventDbPath = dbPath;
  return db;
}

export function toPlain<T extends object>(row: T | undefined): T | undefined {
  if (!row) return undefined;
  return Object.assign({}, row) as T;
}

export function toPlainAll<T extends object>(rows: T[]): T[] {
  return rows.map((r) => Object.assign({}, r) as T);
}
