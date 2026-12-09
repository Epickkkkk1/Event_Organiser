-- SyncSlot Supabase PostgreSQL & Realtime Schema
-- Run this entire script once in the Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  global_name TEXT,
  avatar_url TEXT,
  default_color TEXT,
  guilds_json TEXT NOT NULL DEFAULT '[]',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS guilds_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS public.user_routines (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  days_json TEXT NOT NULL,
  start_min INTEGER NOT NULL DEFAULT 540,
  end_min INTEGER NOT NULL DEFAULT 1080,
  is_public_label INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  exceptions_json TEXT NOT NULL DEFAULT '[]',
  start_date TEXT,
  end_date TEXT,
  created_at BIGINT NOT NULL
);

ALTER TABLE public.user_routines ADD COLUMN IF NOT EXISTS exceptions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE public.user_routines ADD COLUMN IF NOT EXISTS start_date TEXT;
ALTER TABLE public.user_routines ADD COLUMN IF NOT EXISTS end_date TEXT;

CREATE INDEX IF NOT EXISTS idx_user_routines_user ON public.user_routines(user_id);

CREATE TABLE IF NOT EXISTS public.user_busy_blocks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  date_start TEXT NOT NULL,
  date_end TEXT NOT NULL,
  start_min INTEGER,
  end_min INTEGER,
  label TEXT NOT NULL DEFAULT '',
  is_public_label INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_busy_blocks_user ON public.user_busy_blocks(user_id);

CREATE TABLE IF NOT EXISTS public.events (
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
  mode TEXT NOT NULL CHECK (mode IN ('dateOnly', 'timeSlot')),
  status TEXT NOT NULL DEFAULT 'polling' CHECK (status IN ('polling', 'confirmed')),
  search_start TEXT NOT NULL,
  search_end TEXT NOT NULL,
  day_start_min INTEGER NOT NULL DEFAULT 540,
  day_end_min INTEGER NOT NULL DEFAULT 1320,
  duration_mode TEXT NOT NULL DEFAULT 'fixed' CHECK (duration_mode IN ('fixed', 'flexible')),
  duration_value INTEGER NOT NULL DEFAULT 1,
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  deadline TEXT,
  view_mode_override TEXT CHECK (view_mode_override IN ('bars', 'heatmap') OR view_mode_override IS NULL),
  confirmed_json TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

ALTER TABLE public.events ADD COLUMN IF NOT EXISTS host_user_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS discord_guild_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS discord_guild_name TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS restrict_to_guild INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS discord_channel_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS discord_announcement_message_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS discord_scheduled_event_id TEXT;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS discord_event_url TEXT;

CREATE TABLE IF NOT EXISTS public.participants (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'responded')),
  required_by_host INTEGER NOT NULL DEFAULT 0,
  pin_hash TEXT,
  edit_tokens_json TEXT NOT NULL DEFAULT '[]',
  manual_busy_json TEXT NOT NULL DEFAULT '[]',
  discord_user_id TEXT,
  avatar_url TEXT,
  created_at BIGINT NOT NULL
);

ALTER TABLE public.participants ADD COLUMN IF NOT EXISTS discord_user_id TEXT;
ALTER TABLE public.participants ADD COLUMN IF NOT EXISTS avatar_url TEXT;

CREATE INDEX IF NOT EXISTS idx_participants_event ON public.participants(event_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_participants_event_discord
  ON public.participants(event_id, discord_user_id)
  WHERE discord_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.recurring_rules (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES public.participants(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  days_json TEXT NOT NULL,
  start_min INTEGER NOT NULL DEFAULT 540,
  end_min INTEGER NOT NULL DEFAULT 1080,
  is_public_label INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  exceptions_json TEXT NOT NULL DEFAULT '[]',
  start_date TEXT,
  end_date TEXT,
  created_at BIGINT NOT NULL
);

ALTER TABLE public.recurring_rules ADD COLUMN IF NOT EXISTS start_date TEXT;
ALTER TABLE public.recurring_rules ADD COLUMN IF NOT EXISTS end_date TEXT;

CREATE INDEX IF NOT EXISTS idx_rules_participant ON public.recurring_rules(participant_id);

CREATE TABLE IF NOT EXISTS public.event_signals (
  event_id TEXT PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  updated_at BIGINT NOT NULL
);

-- Enable Row Level Security (RLS) on all tables.
-- users, user_routines, events, participants, and recurring_rules have NO anon policies so direct client
-- access is completely blocked (only the Next.js server uses SUPABASE_SECRET_KEY / legacy SUPABASE_SERVICE_ROLE_KEY).
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_routines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_busy_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_signals ENABLE ROW LEVEL SECURITY;

-- Allow anonymous browsers to subscribe to lightweight live-update timestamps only.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'event_signals'
      AND policyname = 'Allow anon select event signals'
  ) THEN
    CREATE POLICY "Allow anon select event signals"
      ON public.event_signals
      FOR SELECT
      TO anon
      USING (true);
  END IF;
END $$;

-- Register event_signals with Supabase Realtime idempotently.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'event_signals'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.event_signals;
  END IF;
END $$;

-- Explicit table grants (required on newer Supabase projects where new tables
-- do not automatically grant privileges to service_role / anon).
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.users,
  public.user_routines,
  public.user_busy_blocks,
  public.events,
  public.participants,
  public.recurring_rules,
  public.event_signals
  TO service_role;
GRANT SELECT ON TABLE public.event_signals TO anon, authenticated;
