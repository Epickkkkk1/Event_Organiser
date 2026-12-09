import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

declare global {
  var __eventDb: DatabaseSync | undefined;
  var __eventDbPath: string | undefined;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  global_name TEXT,
  avatar_url TEXT,
  default_color TEXT,
  guilds_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_routines (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  days_json TEXT NOT NULL,
  start_min INTEGER NOT NULL DEFAULT 540,
  end_min INTEGER NOT NULL DEFAULT 1080,
  is_public_label INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  exceptions_json TEXT NOT NULL DEFAULT '[]',
  start_date TEXT,
  end_date TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_routines_user ON user_routines(user_id);

CREATE TABLE IF NOT EXISTS user_busy_blocks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date_start TEXT NOT NULL,
  date_end TEXT NOT NULL,
  start_min INTEGER,
  end_min INTEGER,
  label TEXT NOT NULL DEFAULT '',
  is_public_label INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_busy_blocks_user ON user_busy_blocks(user_id);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  host_token_hash TEXT NOT NULL,
  host_participant_id TEXT NOT NULL,
  host_user_id TEXT,
  discord_guild_id TEXT,
  discord_guild_name TEXT,
  restrict_to_guild INTEGER NOT NULL DEFAULT 0,
  discord_channel_id TEXT,
  discord_announcement_message_id TEXT,
  discord_scheduled_event_id TEXT,
  discord_event_url TEXT,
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
  discord_user_id TEXT,
  avatar_url TEXT,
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
  start_date TEXT,
  end_date TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rules_participant ON recurring_rules(participant_id);
`;

function ensureColumns(
  db: DatabaseSync,
  table: 'users' | 'user_routines' | 'events' | 'participants' | 'recurring_rules',
  columns: Array<{ name: string; definition: string }>
): void {
  const existing = new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((col) => col.name)
  );
  for (const col of columns) {
    if (!existing.has(col.name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col.name} ${col.definition};`);
    }
  }
}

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

  // Migrate existing SQLite databases idempotently before creating column-dependent indexes
  ensureColumns(db, 'users', [
    { name: 'guilds_json', definition: "TEXT NOT NULL DEFAULT '[]'" },
  ]);
  ensureColumns(db, 'user_routines', [
    { name: 'exceptions_json', definition: "TEXT NOT NULL DEFAULT '[]'" },
    { name: 'start_date', definition: 'TEXT' },
    { name: 'end_date', definition: 'TEXT' },
  ]);
  ensureColumns(db, 'recurring_rules', [
    { name: 'exceptions_json', definition: "TEXT NOT NULL DEFAULT '[]'" },
    { name: 'start_date', definition: 'TEXT' },
    { name: 'end_date', definition: 'TEXT' },
  ]);
  ensureColumns(db, 'events', [
    { name: 'host_user_id', definition: 'TEXT' },
    { name: 'discord_guild_id', definition: 'TEXT' },
    { name: 'discord_guild_name', definition: 'TEXT' },
    { name: 'restrict_to_guild', definition: 'INTEGER NOT NULL DEFAULT 0' },
    { name: 'discord_channel_id', definition: 'TEXT' },
    { name: 'discord_announcement_message_id', definition: 'TEXT' },
    { name: 'discord_scheduled_event_id', definition: 'TEXT' },
    { name: 'discord_event_url', definition: 'TEXT' },
  ]);
  ensureColumns(db, 'participants', [
    { name: 'discord_user_id', definition: 'TEXT' },
    { name: 'avatar_url', definition: 'TEXT' },
  ]);

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_participants_event_discord
      ON participants(event_id, discord_user_id)
      WHERE discord_user_id IS NOT NULL;
  `);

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
