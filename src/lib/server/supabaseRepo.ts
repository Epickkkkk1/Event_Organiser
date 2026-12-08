import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { EventRepository, EventRow, ParticipantRow, RuleRow } from './repoTypes';

declare global {
  var __supabaseAdmin: SupabaseClient | undefined;
  var __supabaseAdminKey: string | undefined;
}

function getAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Supabase environment variables are not configured');
  }
  const cacheKey = `${url}|${serviceKey}`;
  if (globalThis.__supabaseAdmin && globalThis.__supabaseAdminKey === cacheKey) {
    return globalThis.__supabaseAdmin;
  }
  const client = createClient(url, serviceKey, {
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
    const { error } = await sb.from('events').update(fields).eq('id', eventId);
    if (error) throw new Error(`Supabase updateEventRow failed: ${error.message}`);
  },

  async updateEventConfirmed(eventId, status, confirmedJson, updatedAt) {
    const sb = getAdminClient();
    const { error } = await sb
      .from('events')
      .update({ status, confirmed_json: confirmedJson, updated_at: updatedAt })
      .eq('id', eventId);
    if (error) throw new Error(`Supabase updateEventConfirmed failed: ${error.message}`);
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
        const { error: insErr } = await sb.from('recurring_rules').insert(newRules);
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
};

export function getSupabaseRepo(): EventRepository {
  return supabaseRepo;
}
