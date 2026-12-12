import { parseUserGuildsJson } from './auth';
import { emitEventUpdated } from './bus';
import { getDb, toPlain, toPlainAll } from './db';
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

const sqliteRepo: EventRepository = {
  async insertEventAndHost(eventRow, hostParticipantRow) {
    const db = getDb();
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO events (
          id, host_token_hash, host_participant_id,
          host_user_id, discord_guild_id, discord_guild_name, restrict_to_guild,
          discord_channel_id, discord_announcement_message_id, discord_scheduled_event_id, discord_event_url,
          title, mode, status,
          search_start, search_end, day_start_min, day_end_min,
          duration_mode, duration_value, location, description, deadline,
          view_mode_override, confirmed_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        eventRow.id,
        eventRow.host_token_hash,
        eventRow.host_participant_id,
        eventRow.host_user_id,
        eventRow.discord_guild_id,
        eventRow.discord_guild_name,
        eventRow.restrict_to_guild,
        eventRow.discord_channel_id,
        eventRow.discord_announcement_message_id,
        eventRow.discord_scheduled_event_id,
        eventRow.discord_event_url,
        eventRow.title,
        eventRow.mode,
        eventRow.status,
        eventRow.search_start,
        eventRow.search_end,
        eventRow.day_start_min,
        eventRow.day_end_min,
        eventRow.duration_mode,
        eventRow.duration_value,
        eventRow.location,
        eventRow.description,
        eventRow.deadline,
        eventRow.view_mode_override,
        eventRow.confirmed_json,
        eventRow.created_at,
        eventRow.updated_at
      );

      db.prepare(
        `INSERT INTO participants (
          id, event_id, name, color, status, required_by_host,
          pin_hash, edit_tokens_json, manual_busy_json, discord_user_id, avatar_url, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        hostParticipantRow.id,
        hostParticipantRow.event_id,
        hostParticipantRow.name,
        hostParticipantRow.color,
        hostParticipantRow.status,
        hostParticipantRow.required_by_host,
        hostParticipantRow.pin_hash,
        hostParticipantRow.edit_tokens_json,
        hostParticipantRow.manual_busy_json,
        hostParticipantRow.discord_user_id,
        hostParticipantRow.avatar_url,
        hostParticipantRow.created_at
      );

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },

  async getEventById(eventId) {
    const db = getDb();
    return toPlain(db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as EventRow | undefined);
  },

  async getParticipantsByEventId(eventId) {
    const db = getDb();
    return toPlainAll(
      db
        .prepare('SELECT * FROM participants WHERE event_id = ? ORDER BY created_at ASC')
        .all(eventId) as unknown as ParticipantRow[]
    );
  },

  async getParticipantById(eventId, participantId) {
    const db = getDb();
    return toPlain(
      db
        .prepare('SELECT * FROM participants WHERE id = ? AND event_id = ?')
        .get(participantId, eventId) as ParticipantRow | undefined
    );
  },

  async getParticipantByDiscordUser(eventId, discordUserId) {
    const db = getDb();
    return toPlain(
      db
        .prepare('SELECT * FROM participants WHERE event_id = ? AND discord_user_id = ?')
        .get(eventId, discordUserId) as ParticipantRow | undefined
    );
  },

  async getRulesByParticipantIds(participantIds) {
    if (participantIds.length === 0) return [];
    const db = getDb();
    const placeholders = participantIds.map(() => '?').join(',');
    return toPlainAll(
      db
        .prepare(`SELECT * FROM recurring_rules WHERE participant_id IN (${placeholders}) ORDER BY created_at ASC`)
        .all(...participantIds) as unknown as RuleRow[]
    );
  },

  async countParticipants(eventId) {
    const db = getDb();
    const row = db
      .prepare('SELECT COUNT(*) as cnt FROM participants WHERE event_id = ?')
      .get(eventId) as { cnt: number };
    return row.cnt;
  },

  async updateEventRow(eventId, fields) {
    const db = getDb();
    const sets = [
      'title = ?',
      'location = ?',
      'description = ?',
      'search_start = ?',
      'search_end = ?',
      'day_start_min = ?',
      'day_end_min = ?',
      'duration_mode = ?',
      'duration_value = ?',
      'deadline = ?',
      'view_mode_override = ?',
    ];
    const params: Array<string | number | null> = [
      fields.title,
      fields.location,
      fields.description,
      fields.search_start,
      fields.search_end,
      fields.day_start_min,
      fields.day_end_min,
      fields.duration_mode,
      fields.duration_value,
      fields.deadline,
      fields.view_mode_override,
    ];
    if (fields.discord_guild_id !== undefined) {
      sets.push('discord_guild_id = ?');
      params.push(fields.discord_guild_id);
    }
    if (fields.discord_guild_name !== undefined) {
      sets.push('discord_guild_name = ?');
      params.push(fields.discord_guild_name);
    }
    if (fields.restrict_to_guild !== undefined) {
      sets.push('restrict_to_guild = ?');
      params.push(fields.restrict_to_guild);
    }
    if (fields.discord_channel_id !== undefined) {
      sets.push('discord_channel_id = ?');
      params.push(fields.discord_channel_id);
    }
    sets.push('updated_at = ?');
    params.push(fields.updated_at, eventId);

    db.prepare(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  },

  async updateEventDiscordMeta(eventId, patch, updatedAt) {
    const db = getDb();
    const sets: string[] = [];
    const params: Array<string | number | null> = [];
    const keys: Array<keyof typeof patch> = [
      'discord_guild_id',
      'discord_guild_name',
      'discord_channel_id',
      'discord_announcement_message_id',
      'discord_scheduled_event_id',
      'discord_event_url',
    ];
    for (const key of keys) {
      if (patch[key] !== undefined) {
        sets.push(`${key} = ?`);
        params.push(patch[key] ?? null);
      }
    }
    sets.push('updated_at = ?');
    params.push(updatedAt ?? Date.now(), eventId);
    db.prepare(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  },

  async updateEventConfirmed(eventId, status, confirmedJson, updatedAt) {
    const db = getDb();
    db.prepare('UPDATE events SET status = ?, confirmed_json = ?, updated_at = ? WHERE id = ?').run(
      status,
      confirmedJson,
      updatedAt,
      eventId
    );
  },

  async deleteEvent(eventId) {
    const db = getDb();
    db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
  },

  async insertParticipant(row) {
    const db = getDb();
    db.prepare(
      `INSERT INTO participants (
        id, event_id, name, color, status, required_by_host,
        pin_hash, edit_tokens_json, manual_busy_json, discord_user_id, avatar_url, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      row.id,
      row.event_id,
      row.name,
      row.color,
      row.status,
      row.required_by_host,
      row.pin_hash,
      row.edit_tokens_json,
      row.manual_busy_json,
      row.discord_user_id,
      row.avatar_url,
      row.created_at
    );
  },

  async updateParticipantTokens(participantId, editTokensJson) {
    const db = getDb();
    db.prepare('UPDATE participants SET edit_tokens_json = ? WHERE id = ?').run(editTokensJson, participantId);
  },

  async updateParticipantAndRules(eventId, participantId, participantPatch, newRules, updatedAt) {
    const db = getDb();
    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE participants SET name = ?, color = ?, status = ?, required_by_host = ?, manual_busy_json = ?
         WHERE id = ? AND event_id = ?`
      ).run(
        participantPatch.name,
        participantPatch.color,
        participantPatch.status,
        participantPatch.required_by_host,
        participantPatch.manual_busy_json,
        participantId,
        eventId
      );

      if (newRules !== undefined) {
        db.prepare('DELETE FROM recurring_rules WHERE participant_id = ?').run(participantId);
        const insertRule = db.prepare(
          `INSERT INTO recurring_rules (
            id, participant_id, label, days_json, start_min, end_min,
            is_public_label, enabled, exceptions_json, start_date, end_date, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const r of newRules) {
          insertRule.run(
            r.id,
            r.participant_id,
            r.label,
            r.days_json,
            r.start_min,
            r.end_min,
            r.is_public_label,
            r.enabled,
            r.exceptions_json,
            r.start_date ?? null,
            r.end_date ?? null,
            r.created_at
          );
        }
      }

      db.prepare('UPDATE events SET updated_at = ? WHERE id = ?').run(updatedAt, eventId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },

  async deleteParticipant(eventId, participantId, updatedAt) {
    const db = getDb();
    db.prepare('DELETE FROM participants WHERE id = ? AND event_id = ?').run(participantId, eventId);
    db.prepare('UPDATE events SET updated_at = ? WHERE id = ?').run(updatedAt, eventId);
  },

  async notifyEventUpdated(eventId) {
    emitEventUpdated(eventId);
  },

  async upsertUser(user) {
    const db = getDb();
    const now = user.updated_at ?? Date.now();
    const createdAt = user.created_at ?? now;
    const hasDefaultColor = user.default_color !== undefined;
    const hasGuildsJson = user.guilds_json !== undefined;

    db.prepare(
      `INSERT INTO users (id, username, global_name, avatar_url, default_color, guilds_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         username = excluded.username,
         global_name = excluded.global_name,
         avatar_url = excluded.avatar_url,
         default_color = CASE WHEN ? THEN excluded.default_color ELSE users.default_color END,
         guilds_json = CASE WHEN ? THEN excluded.guilds_json ELSE users.guilds_json END,
         updated_at = excluded.updated_at`
    ).run(
      user.id,
      user.username,
      user.global_name,
      user.avatar_url,
      user.default_color ?? null,
      user.guilds_json ?? '[]',
      createdAt,
      now,
      hasDefaultColor ? 1 : 0,
      hasGuildsJson ? 1 : 0
    );

    return toPlain(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as UserRow | undefined)!;
  },

  async getUserById(userId) {
    const db = getDb();
    return toPlain(db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined);
  },

  async updateUserDefaultColor(userId, defaultColor, updatedAt) {
    const db = getDb();
    db.prepare('UPDATE users SET default_color = ?, updated_at = ? WHERE id = ?').run(
      defaultColor,
      updatedAt ?? Date.now(),
      userId
    );
  },

  async updateParticipantColorByDiscordUser(discordUserId, color, updatedAt) {
    const db = getDb();
    const ts = updatedAt ?? Date.now();
    db.exec('BEGIN');
    try {
      const rows = db
        .prepare('SELECT DISTINCT event_id FROM participants WHERE discord_user_id = ?')
        .all(discordUserId) as Array<{ event_id: string }>;
      const eventIds = [...new Set(rows.map((r) => r.event_id).filter(Boolean))];
      if (eventIds.length > 0) {
        db.prepare('UPDATE participants SET color = ? WHERE discord_user_id = ?').run(
          color,
          discordUserId
        );
        const placeholders = eventIds.map(() => '?').join(',');
        db.prepare(`UPDATE events SET updated_at = ? WHERE id IN (${placeholders})`).run(
          ts,
          ...eventIds
        );
      }
      db.exec('COMMIT');
      return eventIds;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },

  async getUserRoutines(userId) {
    const db = getDb();
    return toPlainAll(
      db
        .prepare('SELECT * FROM user_routines WHERE user_id = ? ORDER BY created_at ASC')
        .all(userId) as unknown as UserRoutineRow[]
    );
  },

  async getUserRoutinesByUserIds(userIds) {
    if (userIds.length === 0) return [];
    const db = getDb();
    const placeholders = userIds.map(() => '?').join(',');
    return toPlainAll(
      db
        .prepare(`SELECT * FROM user_routines WHERE user_id IN (${placeholders}) ORDER BY created_at ASC`)
        .all(...userIds) as unknown as UserRoutineRow[]
    );
  },

  async replaceUserRoutines(userId, routines) {
    const db = getDb();
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM user_routines WHERE user_id = ?').run(userId);
      const insertRoutine = db.prepare(
        `INSERT INTO user_routines (
          id, user_id, label, days_json, start_min, end_min, is_public_label, enabled, exceptions_json, start_date, end_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of routines) {
        insertRoutine.run(
          r.id,
          userId,
          r.label,
          r.days_json,
          r.start_min,
          r.end_min,
          r.is_public_label,
          r.enabled,
          r.exceptions_json ?? '[]',
          r.start_date ?? null,
          r.end_date ?? null,
          r.created_at
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return toPlainAll(
      db
        .prepare('SELECT * FROM user_routines WHERE user_id = ? ORDER BY created_at ASC')
        .all(userId) as unknown as UserRoutineRow[]
    );
  },

  async getUserBusyBlocks(userId) {
    const db = getDb();
    return toPlainAll(
      db
        .prepare('SELECT * FROM user_busy_blocks WHERE user_id = ? ORDER BY date_start ASC, created_at ASC')
        .all(userId) as unknown as UserBusyBlockRow[]
    );
  },

  async getUserBusyBlocksByUserIds(userIds) {
    if (userIds.length === 0) return [];
    const db = getDb();
    const placeholders = userIds.map(() => '?').join(',');
    return toPlainAll(
      db
        .prepare(
          `SELECT * FROM user_busy_blocks WHERE user_id IN (${placeholders}) ORDER BY date_start ASC, created_at ASC`
        )
        .all(...userIds) as unknown as UserBusyBlockRow[]
    );
  },

  async insertUserBusyBlock(row) {
    const db = getDb();
    db.prepare(
      `INSERT INTO user_busy_blocks (
        id, user_id, date_start, date_end, start_min, end_min, label, is_public_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      row.id,
      row.user_id,
      row.date_start,
      row.date_end,
      row.start_min,
      row.end_min,
      row.label,
      row.is_public_label,
      row.created_at
    );
    return toPlain(
      db.prepare('SELECT * FROM user_busy_blocks WHERE id = ?').get(row.id) as unknown as UserBusyBlockRow | undefined
    )!;
  },

  async deleteUserBusyBlock(userId, blockId) {
    const db = getDb();
    db.prepare('DELETE FROM user_busy_blocks WHERE id = ? AND user_id = ?').run(blockId, userId);
  },

  async syncUserBusyBlocksBatch(userId, deleteIds, insertRows) {
    if (deleteIds.length === 0 && insertRows.length === 0) return;
    const db = getDb();
    db.exec('BEGIN');
    try {
      if (deleteIds.length > 0) {
        const placeholders = deleteIds.map(() => '?').join(',');
        db.prepare(
          `DELETE FROM user_busy_blocks WHERE user_id = ? AND id IN (${placeholders})`
        ).run(userId, ...deleteIds);
      }
      if (insertRows.length > 0) {
        const stmt = db.prepare(
          `INSERT INTO user_busy_blocks (
            id, user_id, date_start, date_end, start_min, end_min, label, is_public_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const row of insertRows) {
          stmt.run(
            row.id,
            row.user_id,
            row.date_start,
            row.date_end,
            row.start_min,
            row.end_min,
            row.label,
            row.is_public_label,
            row.created_at
          );
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },

  async listUsersSharingGuilds(userId, guildIds) {
    const db = getDb();
    const rows = toPlainAll(
      db.prepare('SELECT * FROM users ORDER BY updated_at DESC').all() as unknown as UserRow[]
    );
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
    const db = getDb();
    const uniqueGuilds = [...new Set(guildIds.filter((id) => typeof id === 'string' && id.length > 0))];
    const guildClause =
      uniqueGuilds.length > 0 ? `OR e.discord_guild_id IN (${uniqueGuilds.map(() => '?').join(',')})` : '';
    const rows = db
      .prepare(
        `SELECT DISTINCT e.*
         FROM events e
         LEFT JOIN participants p ON p.event_id = e.id AND p.discord_user_id = ?
         WHERE e.host_user_id = ?
            OR p.id IS NOT NULL
            ${guildClause}
         ORDER BY e.updated_at DESC`
      )
      .all(userId, userId, ...uniqueGuilds) as unknown as EventRow[];
    return toPlainAll(rows);
  },

  async listEventsByGuild(guildId) {
    if (!guildId) return [];
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM events WHERE discord_guild_id = ? ORDER BY updated_at DESC')
      .all(guildId) as unknown as EventRow[];
    return toPlainAll(rows);
  },

  async listConfirmedEventsForUserIds(userIds) {
    const uniqueIds = [...new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))];
    if (uniqueIds.length === 0) return [];
    const db = getDb();
    const placeholders = uniqueIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT DISTINCT e.*
         FROM events e
         INNER JOIN participants p ON p.event_id = e.id
         WHERE e.status = 'confirmed'
           AND e.confirmed_json IS NOT NULL
           AND p.discord_user_id IN (${placeholders})
         ORDER BY e.updated_at DESC`
      )
      .all(...uniqueIds) as unknown as EventRow[];
    return toPlainAll(rows);
  },

  async getPollingParticipantRulesByDiscordUser(discordUserId) {
    const db = getDb();
    const partEventRows = db
      .prepare(
        `SELECT p.id AS participant_id, e.id AS event_id, e.mode, e.day_start_min, e.day_end_min
         FROM participants p
         INNER JOIN events e ON e.id = p.event_id
         WHERE p.discord_user_id = ?
           AND e.status = 'polling'`
      )
      .all(discordUserId) as Array<{
      participant_id: string;
      event_id: string;
      mode: EventRow['mode'];
      day_start_min: number;
      day_end_min: number;
    }>;

    if (partEventRows.length === 0) return [];

    const participantIds = [...new Set(partEventRows.map((r) => r.participant_id))];
    const placeholders = participantIds.map(() => '?').join(',');
    const ruleRows = toPlainAll(
      db
        .prepare(
          `SELECT * FROM recurring_rules
           WHERE participant_id IN (${placeholders})
           ORDER BY created_at ASC`
        )
        .all(...participantIds) as unknown as RuleRow[]
    );

    const rulesByParticipant = new Map<string, RuleRow[]>();
    for (const rule of ruleRows) {
      const bucket = rulesByParticipant.get(rule.participant_id) || [];
      bucket.push(rule);
      rulesByParticipant.set(rule.participant_id, bucket);
    }

    const results: PollingParticipantRules[] = partEventRows.map((row) => ({
      eventId: row.event_id,
      eventMode: row.mode,
      dayStartMin: Number(row.day_start_min),
      dayEndMin: Number(row.day_end_min),
      participantId: row.participant_id,
      rules: rulesByParticipant.get(row.participant_id) || [],
    }));
    return results;
  },

  async updateRuleExceptions(updates, eventIds, updatedAt) {
    if (updates.length === 0) return;
    const db = getDb();
    const uniqueEventIds = [
      ...new Set(eventIds.filter((id) => typeof id === 'string' && id.length > 0)),
    ];
    db.exec('BEGIN');
    try {
      const updateRuleStmt = db.prepare(
        'UPDATE recurring_rules SET exceptions_json = ? WHERE id = ?'
      );
      const updateRuleWithPeriodStmt = db.prepare(
        'UPDATE recurring_rules SET exceptions_json = ?, start_date = ?, end_date = ? WHERE id = ?'
      );
      for (const u of updates) {
        if (u.startDate !== undefined || u.endDate !== undefined) {
          updateRuleWithPeriodStmt.run(
            u.exceptionsJson,
            u.startDate ?? null,
            u.endDate ?? null,
            u.ruleId
          );
        } else {
          updateRuleStmt.run(u.exceptionsJson, u.ruleId);
        }
      }
      const updateEventStmt = db.prepare('UPDATE events SET updated_at = ? WHERE id = ?');
      for (const eventId of uniqueEventIds) {
        updateEventStmt.run(updatedAt, eventId);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },
};

export function getSqliteRepo(): EventRepository {
  return sqliteRepo;
}
