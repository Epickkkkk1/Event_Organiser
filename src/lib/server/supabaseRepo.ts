import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseUserGuildsJson } from './auth';
import { ServiceError } from './errors';
import type {
  EventRepository,
  EventRow,
  ParticipantRow,
  PollingParticipantRules,
  RuleRow,
  UserBusyBlockRow,
  UserRoutineRow,
  UserRow,
} from './repoTypes';

declare global {
  var __supabaseAdmin: SupabaseClient | undefined;
  var __supabaseAdminKey: string | undefined;
}

export function getSupabaseServerUrl(): string {
  return (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
}

export function getSupabaseSecretKey(): string {
  return (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}

function getAdminClient(): SupabaseClient {
  const url = getSupabaseServerUrl();
  const secretKey = getSupabaseSecretKey();
  if (!url || !secretKey) {
    throw new Error('Supabase environment variables are not configured');
  }
  const cacheKey = `${url}|${secretKey}`;
  if (globalThis.__supabaseAdmin && globalThis.__supabaseAdminKey === cacheKey) {
    return globalThis.__supabaseAdmin;
  }
  const client = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  globalThis.__supabaseAdmin = client;
  globalThis.__supabaseAdminKey = cacheKey;
  return client;
}

function normalizeEventRow(row: Record<string, unknown>): EventRow {
  return {
    ...(row as unknown as EventRow),
    host_user_id: (row.host_user_id as string | null) ?? null,
    discord_guild_id: (row.discord_guild_id as string | null) ?? null,
    discord_guild_name: (row.discord_guild_name as string | null) ?? null,
    restrict_to_guild: Number(row.restrict_to_guild ?? 0),
    discord_channel_id: (row.discord_channel_id as string | null) ?? null,
    discord_announcement_message_id: (row.discord_announcement_message_id as string | null) ?? null,
    discord_scheduled_event_id: (row.discord_scheduled_event_id as string | null) ?? null,
    discord_event_url: (row.discord_event_url as string | null) ?? null,
    day_start_min: Number(row.day_start_min),
    day_end_min: Number(row.day_end_min),
    duration_value: Number(row.duration_value),
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

function normalizeParticipantRow(row: Record<string, unknown>): ParticipantRow {
  return {
    ...(row as unknown as ParticipantRow),
    required_by_host: Number(row.required_by_host),
    discord_user_id: (row.discord_user_id as string | null) ?? null,
    avatar_url: (row.avatar_url as string | null) ?? null,
    created_at: Number(row.created_at),
  };
}

function normalizeRuleRow(row: Record<string, unknown>): RuleRow {
  return {
    ...(row as unknown as RuleRow),
    start_min: Number(row.start_min),
    end_min: Number(row.end_min),
    is_public_label: Number(row.is_public_label),
    enabled: Number(row.enabled),
    exceptions_json: typeof row.exceptions_json === 'string' ? row.exceptions_json : '[]',
    start_date: typeof row.start_date === 'string' && row.start_date ? row.start_date : null,
    end_date: typeof row.end_date === 'string' && row.end_date ? row.end_date : null,
    created_at: Number(row.created_at),
  };
}

function normalizeUserRow(row: Record<string, unknown>): UserRow {
  return {
    ...(row as unknown as UserRow),
    global_name: (row.global_name as string | null) ?? null,
    avatar_url: (row.avatar_url as string | null) ?? null,
    default_color: (row.default_color as string | null) ?? null,
    guilds_json: typeof row.guilds_json === 'string' ? row.guilds_json : '[]',
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

function normalizeUserRoutineRow(row: Record<string, unknown>): UserRoutineRow {
  return {
    ...(row as unknown as UserRoutineRow),
    start_min: Number(row.start_min),
    end_min: Number(row.end_min),
    is_public_label: Number(row.is_public_label),
    enabled: Number(row.enabled),
    exceptions_json: typeof row.exceptions_json === 'string' ? row.exceptions_json : '[]',
    start_date: typeof row.start_date === 'string' && row.start_date ? row.start_date : null,
    end_date: typeof row.end_date === 'string' && row.end_date ? row.end_date : null,
    created_at: Number(row.created_at),
  };
}

function normalizeUserBusyBlockRow(row: Record<string, unknown>): UserBusyBlockRow {
  return {
    ...(row as unknown as UserBusyBlockRow),
    start_min: row.start_min !== null && row.start_min !== undefined ? Number(row.start_min) : null,
    end_min: row.end_min !== null && row.end_min !== undefined ? Number(row.end_min) : null,
    is_public_label: Number(row.is_public_label ?? 0),
    created_at: Number(row.created_at),
  };
}

const supabaseRepo: EventRepository = {
  async insertEventAndHost(eventRow, hostParticipantRow) {
    const sb = getAdminClient();
    const { error: eventErr } = await sb.from('events').insert(eventRow);
    if (eventErr) throw new Error(`Supabase insert event failed: ${eventErr.message}`);

    const { error: partErr } = await sb.from('participants').insert(hostParticipantRow);
    if (partErr) {
      await sb.from('events').delete().eq('id', eventRow.id);
      throw new Error(`Supabase insert host participant failed: ${partErr.message}`);
    }

    const { error: sigErr } = await sb
      .from('event_signals')
      .upsert({ event_id: eventRow.id, updated_at: eventRow.updated_at }, { onConflict: 'event_id' });
    if (sigErr) throw new Error(`Supabase insert event signal failed: ${sigErr.message}`);
  },

  async getEventById(eventId) {
    const sb = getAdminClient();
    const { data, error } = await sb.from('events').select('*').eq('id', eventId).maybeSingle();
    if (error) throw new Error(`Supabase getEventById failed: ${error.message}`);
    return data ? normalizeEventRow(data as Record<string, unknown>) : undefined;
  },

  async getParticipantsByEventId(eventId) {
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('participants')
      .select('*')
      .eq('event_id', eventId)
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Supabase getParticipantsByEventId failed: ${error.message}`);
    return (data || []).map((r) => normalizeParticipantRow(r as Record<string, unknown>));
  },

  async getParticipantById(eventId, participantId) {
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('participants')
      .select('*')
      .eq('id', participantId)
      .eq('event_id', eventId)
      .maybeSingle();
    if (error) throw new Error(`Supabase getParticipantById failed: ${error.message}`);
    return data ? normalizeParticipantRow(data as Record<string, unknown>) : undefined;
  },

  async getParticipantByDiscordUser(eventId, discordUserId) {
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('participants')
      .select('*')
      .eq('event_id', eventId)
      .eq('discord_user_id', discordUserId)
      .maybeSingle();
    if (error) throw new Error(`Supabase getParticipantByDiscordUser failed: ${error.message}`);
    return data ? normalizeParticipantRow(data as Record<string, unknown>) : undefined;
  },

  async getRulesByParticipantIds(participantIds) {
    if (participantIds.length === 0) return [];
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('recurring_rules')
      .select('*')
      .in('participant_id', participantIds)
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Supabase getRulesByParticipantIds failed: ${error.message}`);
    return (data || []).map((r) => normalizeRuleRow(r as Record<string, unknown>));
  },

  async countParticipants(eventId) {
    const sb = getAdminClient();
    const { count, error } = await sb
      .from('participants')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId);
    if (error) throw new Error(`Supabase countParticipants failed: ${error.message}`);
    return count ?? 0;
  },

  async updateEventRow(eventId, fields) {
    const sb = getAdminClient();
    const payload: Record<string, unknown> = {
      title: fields.title,
      location: fields.location,
      description: fields.description,
      search_start: fields.search_start,
      search_end: fields.search_end,
      day_start_min: fields.day_start_min,
      day_end_min: fields.day_end_min,
      duration_mode: fields.duration_mode,
      duration_value: fields.duration_value,
      deadline: fields.deadline,
      view_mode_override: fields.view_mode_override,
      updated_at: fields.updated_at,
    };
    if (fields.discord_guild_id !== undefined) payload.discord_guild_id = fields.discord_guild_id;
    if (fields.discord_guild_name !== undefined) payload.discord_guild_name = fields.discord_guild_name;
    if (fields.restrict_to_guild !== undefined) payload.restrict_to_guild = fields.restrict_to_guild;
    if (fields.discord_channel_id !== undefined) payload.discord_channel_id = fields.discord_channel_id;

    const { error } = await sb.from('events').update(payload).eq('id', eventId);
    if (error) throw new Error(`Supabase updateEventRow failed: ${error.message}`);
  },

  async updateEventDiscordMeta(eventId, patch, updatedAt) {
    const sb = getAdminClient();
    const payload: Record<string, unknown> = {
      updated_at: updatedAt ?? Date.now(),
    };
    if (patch.discord_guild_id !== undefined) payload.discord_guild_id = patch.discord_guild_id;
    if (patch.discord_guild_name !== undefined) payload.discord_guild_name = patch.discord_guild_name;
    if (patch.discord_channel_id !== undefined) payload.discord_channel_id = patch.discord_channel_id;
    if (patch.discord_announcement_message_id !== undefined) {
      payload.discord_announcement_message_id = patch.discord_announcement_message_id;
    }
    if (patch.discord_scheduled_event_id !== undefined) {
      payload.discord_scheduled_event_id = patch.discord_scheduled_event_id;
    }
    if (patch.discord_event_url !== undefined) payload.discord_event_url = patch.discord_event_url;

    const { error } = await sb.from('events').update(payload).eq('id', eventId);
    if (error) throw new Error(`Supabase updateEventDiscordMeta failed: ${error.message}`);
  },

  async updateEventConfirmed(eventId, status, confirmedJson, updatedAt) {
    const sb = getAdminClient();
    const { error } = await sb
      .from('events')
      .update({ status, confirmed_json: confirmedJson, updated_at: updatedAt })
      .eq('id', eventId);
    if (error) throw new Error(`Supabase updateEventConfirmed failed: ${error.message}`);
  },

  async deleteEvent(eventId) {
    const sb = getAdminClient();
    const { error } = await sb.from('events').delete().eq('id', eventId);
    if (error) throw new Error(`Supabase deleteEvent failed: ${error.message}`);
  },

  async insertParticipant(row) {
    const sb = getAdminClient();
    const { error } = await sb.from('participants').insert(row);
    if (error) throw new Error(`Supabase insertParticipant failed: ${error.message}`);
  },

  async updateParticipantTokens(participantId, editTokensJson) {
    const sb = getAdminClient();
    const { error } = await sb
      .from('participants')
      .update({ edit_tokens_json: editTokensJson })
      .eq('id', participantId);
    if (error) throw new Error(`Supabase updateParticipantTokens failed: ${error.message}`);
  },

  async updateParticipantAndRules(eventId, participantId, participantPatch, newRules, updatedAt) {
    const sb = getAdminClient();
    const { error: partErr } = await sb
      .from('participants')
      .update(participantPatch)
      .eq('id', participantId)
      .eq('event_id', eventId);
    if (partErr) throw new Error(`Supabase updateParticipant failed: ${partErr.message}`);

    if (newRules !== undefined) {
      const { error: delErr } = await sb.from('recurring_rules').delete().eq('participant_id', participantId);
      if (delErr) throw new Error(`Supabase delete recurring_rules failed: ${delErr.message}`);

      if (newRules.length > 0) {
        const normalizedRules = newRules.map((r) => ({
          ...r,
          start_date: r.start_date ?? null,
          end_date: r.end_date ?? null,
        }));
        const { error: insErr } = await sb.from('recurring_rules').insert(normalizedRules);
        if (insErr && /(start_date|end_date)/i.test(insErr.message)) {
          throw new ServiceError(
            500,
            'SCHEMA_MISSING_COLUMN',
            'Database schema is missing recurring_rules.start_date / end_date. Run supabase/schema.sql in the Supabase SQL Editor.'
          );
        }
        if (insErr) throw new Error(`Supabase insert recurring_rules failed: ${insErr.message}`);
      }
    }

    const { error: evErr } = await sb.from('events').update({ updated_at: updatedAt }).eq('id', eventId);
    if (evErr) throw new Error(`Supabase touch event failed: ${evErr.message}`);
  },

  async deleteParticipant(eventId, participantId, updatedAt) {
    const sb = getAdminClient();
    const { error: delErr } = await sb
      .from('participants')
      .delete()
      .eq('id', participantId)
      .eq('event_id', eventId);
    if (delErr) throw new Error(`Supabase deleteParticipant failed: ${delErr.message}`);

    const { error: evErr } = await sb.from('events').update({ updated_at: updatedAt }).eq('id', eventId);
    if (evErr) throw new Error(`Supabase touch event failed: ${evErr.message}`);
  },

  async notifyEventUpdated(eventId) {
    const sb = getAdminClient();
    const { error } = await sb
      .from('event_signals')
      .upsert({ event_id: eventId, updated_at: Date.now() }, { onConflict: 'event_id' });
    if (error) throw new Error(`Supabase notifyEventUpdated failed: ${error.message}`);
  },

  async upsertUser(user) {
    const sb = getAdminClient();
    const now = user.updated_at ?? Date.now();
    const createdAt = user.created_at ?? now;

    const { data: existing, error: fetchErr } = await sb
      .from('users')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    if (fetchErr) throw new Error(`Supabase upsertUser lookup failed: ${fetchErr.message}`);

    if (existing) {
      const updatePayload: Record<string, unknown> = {
        username: user.username,
        global_name: user.global_name,
        avatar_url: user.avatar_url,
        updated_at: now,
      };
      if (user.default_color !== undefined) {
        updatePayload.default_color = user.default_color;
      }
      if (user.guilds_json !== undefined) {
        updatePayload.guilds_json = user.guilds_json;
      }
      const { data, error } = await sb
        .from('users')
        .update(updatePayload)
        .eq('id', user.id)
        .select('*')
        .single();
      if (error && user.guilds_json !== undefined && /guilds_json/i.test(error.message)) {
        console.warn('Supabase users.guilds_json column missing; run supabase/schema.sql to persist guilds');
        delete updatePayload.guilds_json;
        const retry = await sb
          .from('users')
          .update(updatePayload)
          .eq('id', user.id)
          .select('*')
          .single();
        if (retry.error) throw new Error(`Supabase upsertUser update failed: ${retry.error.message}`);
        return normalizeUserRow(retry.data as Record<string, unknown>);
      }
      if (error) throw new Error(`Supabase upsertUser update failed: ${error.message}`);
      return normalizeUserRow(data as Record<string, unknown>);
    }

    const insertPayload: Record<string, unknown> = {
      id: user.id,
      username: user.username,
      global_name: user.global_name,
      avatar_url: user.avatar_url,
      default_color: user.default_color ?? null,
      guilds_json: user.guilds_json ?? '[]',
      created_at: createdAt,
      updated_at: now,
    };
    const { data, error } = await sb
      .from('users')
      .insert(insertPayload)
      .select('*')
      .single();
    if (error && /guilds_json/i.test(error.message)) {
      console.warn('Supabase users.guilds_json column missing; run supabase/schema.sql to persist guilds');
      delete insertPayload.guilds_json;
      const retry = await sb
        .from('users')
        .insert(insertPayload)
        .select('*')
        .single();
      if (retry.error) throw new Error(`Supabase upsertUser insert failed: ${retry.error.message}`);
      return normalizeUserRow(retry.data as Record<string, unknown>);
    }
    if (error) throw new Error(`Supabase upsertUser insert failed: ${error.message}`);
    return normalizeUserRow(data as Record<string, unknown>);
  },

  async getUserById(userId) {
    const sb = getAdminClient();
    const { data, error } = await sb.from('users').select('*').eq('id', userId).maybeSingle();
    if (error) throw new Error(`Supabase getUserById failed: ${error.message}`);
    return data ? normalizeUserRow(data as Record<string, unknown>) : undefined;
  },

  async updateUserDefaultColor(userId, defaultColor, updatedAt) {
    const sb = getAdminClient();
    const { error } = await sb
      .from('users')
      .update({ default_color: defaultColor, updated_at: updatedAt ?? Date.now() })
      .eq('id', userId);
    if (error) throw new Error(`Supabase updateUserDefaultColor failed: ${error.message}`);
  },

  async updateParticipantColorByDiscordUser(discordUserId, color, updatedAt) {
    const sb = getAdminClient();
    const ts = updatedAt ?? Date.now();
    const { data, error } = await sb
      .from('participants')
      .update({ color })
      .eq('discord_user_id', discordUserId)
      .select('event_id');
    if (error) {
      throw new Error(`Supabase updateParticipantColorByDiscordUser failed: ${error.message}`);
    }
    const eventIds = [
      ...new Set(
        (data || [])
          .map((row) => (row as { event_id?: unknown }).event_id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      ),
    ];
    if (eventIds.length > 0) {
      const { error: evErr } = await sb
        .from('events')
        .update({ updated_at: ts })
        .in('id', eventIds);
      if (evErr) throw new Error(`Supabase touch events failed: ${evErr.message}`);
    }
    return eventIds;
  },

  async getUserRoutines(userId) {
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('user_routines')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Supabase getUserRoutines failed: ${error.message}`);
    return (data || []).map((r) => normalizeUserRoutineRow(r as Record<string, unknown>));
  },

  async getUserRoutinesByUserIds(userIds) {
    if (userIds.length === 0) return [];
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('user_routines')
      .select('*')
      .in('user_id', userIds)
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Supabase getUserRoutinesByUserIds failed: ${error.message}`);
    return (data || []).map((r) => normalizeUserRoutineRow(r as Record<string, unknown>));
  },

  async replaceUserRoutines(userId, routines) {
    const sb = getAdminClient();
    const { error: schemaErr } = await sb
      .from('user_routines')
      .select('exceptions_json, start_date, end_date')
      .limit(1);
    if (schemaErr && /(exceptions_json|start_date|end_date)/i.test(schemaErr.message)) {
      throw new ServiceError(
        500,
        'SCHEMA_MISSING_COLUMN',
        'Database schema is missing required user_routines columns (exceptions_json, start_date, end_date). Run supabase/schema.sql in the Supabase SQL Editor.'
      );
    }
    if (schemaErr) {
      throw new Error(`Supabase user_routines schema check failed: ${schemaErr.message}`);
    }

    const { error: delErr } = await sb.from('user_routines').delete().eq('user_id', userId);
    if (delErr) throw new Error(`Supabase delete user_routines failed: ${delErr.message}`);

    if (routines.length > 0) {
      const normalized = routines.map((r) => ({
        ...r,
        user_id: userId,
        exceptions_json: r.exceptions_json ?? '[]',
        start_date: r.start_date ?? null,
        end_date: r.end_date ?? null,
      }));
      const { error: insErr } = await sb.from('user_routines').insert(normalized);
      if (insErr && /(exceptions_json|start_date|end_date)/i.test(insErr.message)) {
        throw new ServiceError(
          500,
          'SCHEMA_MISSING_COLUMN',
          'Database schema is missing required user_routines columns (exceptions_json, start_date, end_date). Run supabase/schema.sql in the Supabase SQL Editor.'
        );
      }
      if (insErr) {
        throw new Error(`Supabase insert user_routines failed: ${insErr.message}`);
      }
    }

    return supabaseRepo.getUserRoutines(userId);
  },

  async getPollingParticipantRulesByDiscordUser(discordUserId) {
    const sb = getAdminClient();
    const { data: partRows, error: partErr } = await sb
      .from('participants')
      .select('id, event_id')
      .eq('discord_user_id', discordUserId);
    if (partErr) {
      throw new Error(`Supabase getPollingParticipantRules participants failed: ${partErr.message}`);
    }
    if (!partRows || partRows.length === 0) return [];

    const eventIds = [
      ...new Set(partRows.map((p) => p.event_id as string).filter(Boolean)),
    ];
    if (eventIds.length === 0) return [];

    const { data: eventRows, error: evErr } = await sb
      .from('events')
      .select('id, mode, day_start_min, day_end_min')
      .in('id', eventIds)
      .eq('status', 'polling');
    if (evErr) {
      throw new Error(`Supabase getPollingParticipantRules events failed: ${evErr.message}`);
    }
    if (!eventRows || eventRows.length === 0) return [];

    const pollingEvents = new Map<
      string,
      { mode: EventRow['mode']; dayStartMin: number; dayEndMin: number }
    >();
    for (const ev of eventRows) {
      pollingEvents.set(ev.id as string, {
        mode: ev.mode as EventRow['mode'],
        dayStartMin: Number(ev.day_start_min),
        dayEndMin: Number(ev.day_end_min),
      });
    }

    const pollingParticipants = partRows.filter((p) =>
      pollingEvents.has(p.event_id as string)
    );
    if (pollingParticipants.length === 0) return [];

    const participantIds = [
      ...new Set(pollingParticipants.map((p) => p.id as string).filter(Boolean)),
    ];
    const { data: ruleRows, error: ruleErr } = await sb
      .from('recurring_rules')
      .select('*')
      .in('participant_id', participantIds)
      .order('created_at', { ascending: true });
    if (ruleErr) {
      throw new Error(`Supabase getPollingParticipantRules rules failed: ${ruleErr.message}`);
    }

    const rulesByParticipant = new Map<string, RuleRow[]>();
    for (const raw of ruleRows || []) {
      const rule = normalizeRuleRow(raw as Record<string, unknown>);
      const bucket = rulesByParticipant.get(rule.participant_id) || [];
      bucket.push(rule);
      rulesByParticipant.set(rule.participant_id, bucket);
    }

    const results: PollingParticipantRules[] = [];
    for (const p of pollingParticipants) {
      const ev = pollingEvents.get(p.event_id as string);
      if (!ev) continue;
      results.push({
        eventId: p.event_id as string,
        eventMode: ev.mode,
        dayStartMin: ev.dayStartMin,
        dayEndMin: ev.dayEndMin,
        participantId: p.id as string,
        rules: rulesByParticipant.get(p.id as string) || [],
      });
    }
    return results;
  },

  async updateRuleExceptions(updates, eventIds, updatedAt) {
    if (updates.length === 0) return;
    const sb = getAdminClient();
    await Promise.all(
      updates.map(async (u) => {
        const payload: Record<string, unknown> = { exceptions_json: u.exceptionsJson };
        if (u.startDate !== undefined) payload.start_date = u.startDate ?? null;
        if (u.endDate !== undefined) payload.end_date = u.endDate ?? null;
        const { error } = await sb
          .from('recurring_rules')
          .update(payload)
          .eq('id', u.ruleId);
        if (error) {
          throw new Error(`Supabase updateRuleExceptions failed: ${error.message}`);
        }
      })
    );
    const uniqueEventIds = [
      ...new Set(eventIds.filter((id) => typeof id === 'string' && id.length > 0)),
    ];
    if (uniqueEventIds.length > 0) {
      const { error: evErr } = await sb
        .from('events')
        .update({ updated_at: updatedAt })
        .in('id', uniqueEventIds);
      if (evErr) {
        throw new Error(`Supabase touch polling events failed: ${evErr.message}`);
      }
    }
  },

  async getUserBusyBlocks(userId) {
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('user_busy_blocks')
      .select('*')
      .eq('user_id', userId)
      .order('date_start', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      if (/user_busy_blocks/i.test(error.message)) {
        console.warn('Supabase user_busy_blocks table missing; run supabase/schema.sql');
        return [];
      }
      throw new Error(`Supabase getUserBusyBlocks failed: ${error.message}`);
    }
    return (data || []).map((r) => normalizeUserBusyBlockRow(r as Record<string, unknown>));
  },

  async getUserBusyBlocksByUserIds(userIds) {
    if (userIds.length === 0) return [];
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('user_busy_blocks')
      .select('*')
      .in('user_id', userIds)
      .order('date_start', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      if (/user_busy_blocks/i.test(error.message)) {
        console.warn('Supabase user_busy_blocks table missing; run supabase/schema.sql');
        return [];
      }
      throw new Error(`Supabase getUserBusyBlocksByUserIds failed: ${error.message}`);
    }
    return (data || []).map((r) => normalizeUserBusyBlockRow(r as Record<string, unknown>));
  },

  async insertUserBusyBlock(row) {
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('user_busy_blocks')
      .insert(row)
      .select('*')
      .single();
    if (error) throw new Error(`Supabase insertUserBusyBlock failed: ${error.message}`);
    return normalizeUserBusyBlockRow(data as Record<string, unknown>);
  },

  async deleteUserBusyBlock(userId, blockId) {
    const sb = getAdminClient();
    const { error } = await sb
      .from('user_busy_blocks')
      .delete()
      .eq('id', blockId)
      .eq('user_id', userId);
    if (error) throw new Error(`Supabase deleteUserBusyBlock failed: ${error.message}`);
  },

  async syncUserBusyBlocksBatch(userId, deleteIds, insertRows) {
    if (deleteIds.length === 0 && insertRows.length === 0) return;
    const sb = getAdminClient();
    if (deleteIds.length > 0) {
      const { error: delErr } = await sb
        .from('user_busy_blocks')
        .delete()
        .eq('user_id', userId)
        .in('id', deleteIds);
      if (delErr) {
        throw new Error(`Supabase batch delete user_busy_blocks failed: ${delErr.message}`);
      }
    }
    if (insertRows.length > 0) {
      const { error: insErr } = await sb.from('user_busy_blocks').insert(insertRows);
      if (insErr) {
        throw new Error(`Supabase batch insert user_busy_blocks failed: ${insErr.message}`);
      }
    }
  },

  async listUsersSharingGuilds(userId, guildIds) {
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('users')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`Supabase listUsersSharingGuilds failed: ${error.message}`);
    const rows = (data || []).map((r) => normalizeUserRow(r as Record<string, unknown>));
    const uniqueGuilds = [...new Set(guildIds.filter((id) => typeof id === 'string' && id.length > 0))];
    if (uniqueGuilds.length === 0) return rows;
    const guildSet = new Set(uniqueGuilds);
    return rows.filter(
      (row) =>
        row.id === userId ||
        parseUserGuildsJson(row.guilds_json).some((g) => guildSet.has(g.id))
    );
  },

  async listEventsForUser(userId, guildIds) {
    const sb = getAdminClient();
    const uniqueGuilds = [...new Set(guildIds.filter((id) => typeof id === 'string' && id.length > 0))];

    const { data: partRows, error: partErr } = await sb
      .from('participants')
      .select('event_id')
      .eq('discord_user_id', userId);
    if (partErr) throw new Error(`Supabase listEventsForUser participants failed: ${partErr.message}`);

    const joinedEventIds = [
      ...new Set((partRows || []).map((r) => r.event_id as string).filter(Boolean)),
    ];

    const queries: Array<PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>> = [
      sb.from('events').select('*').eq('host_user_id', userId),
    ];

    if (joinedEventIds.length > 0) {
      queries.push(sb.from('events').select('*').in('id', joinedEventIds));
    }
    if (uniqueGuilds.length > 0) {
      queries.push(sb.from('events').select('*').in('discord_guild_id', uniqueGuilds));
    }

    const results = await Promise.all(queries);
    const byId = new Map<string, EventRow>();
    for (const res of results) {
      if (res.error) throw new Error(`Supabase listEventsForUser failed: ${res.error.message}`);
      for (const raw of res.data || []) {
        const normalized = normalizeEventRow(raw);
        byId.set(normalized.id, normalized);
      }
    }

    return Array.from(byId.values()).sort((a, b) => b.updated_at - a.updated_at);
  },

  async listEventsByGuild(guildId) {
    if (!guildId) return [];
    const sb = getAdminClient();
    const { data, error } = await sb
      .from('events')
      .select('*')
      .eq('discord_guild_id', guildId)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`Supabase listEventsByGuild failed: ${error.message}`);
    return (data || []).map((raw) => normalizeEventRow(raw as Record<string, unknown>));
  },

  async listConfirmedEventsForUserIds(userIds) {
    const uniqueIds = [...new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))];
    if (uniqueIds.length === 0) return [];
    const sb = getAdminClient();

    const { data: partRows, error: partErr } = await sb
      .from('participants')
      .select('event_id')
      .in('discord_user_id', uniqueIds);
    if (partErr) throw new Error(`Supabase listConfirmedEventsForUserIds participants failed: ${partErr.message}`);

    const eventIds = [
      ...new Set((partRows || []).map((r) => r.event_id as string).filter(Boolean)),
    ];
    if (eventIds.length === 0) return [];

    const { data, error } = await sb
      .from('events')
      .select('*')
      .in('id', eventIds)
      .eq('status', 'confirmed')
      .not('confirmed_json', 'is', null)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`Supabase listConfirmedEventsForUserIds events failed: ${error.message}`);

    return (data || []).map((raw) => normalizeEventRow(raw as Record<string, unknown>));
  },
};

export function getSupabaseRepo(): EventRepository {
  return supabaseRepo;
}
