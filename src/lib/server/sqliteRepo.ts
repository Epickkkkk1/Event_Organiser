import { emitEventUpdated } from './bus';
import { getDb, toPlain, toPlainAll } from './db';
import type { EventRepository, EventRow, ParticipantRow, RuleRow } from './repoTypes';

const sqliteRepo: EventRepository = {
  async insertEventAndHost(eventRow, hostParticipantRow) {
    const db = getDb();
    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO events (
          id, host_token_hash, host_participant_id, title, mode, status,
          search_start, search_end, day_start_min, day_end_min,
          duration_mode, duration_value, location, description, deadline,
          view_mode_override, confirmed_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        eventRow.id,
        eventRow.host_token_hash,
        eventRow.host_participant_id,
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
          pin_hash, edit_tokens_json, manual_busy_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
    db.prepare(
      `UPDATE events SET
        title = ?, location = ?, description = ?,
        search_start = ?, search_end = ?,
        day_start_min = ?, day_end_min = ?,
        duration_mode = ?, duration_value = ?,
        deadline = ?, view_mode_override = ?, updated_at = ?
       WHERE id = ?`
    ).run(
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
      fields.updated_at,
      eventId
    );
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

  async insertParticipant(row) {
    const db = getDb();
    db.prepare(
      `INSERT INTO participants (
        id, event_id, name, color, status, required_by_host,
        pin_hash, edit_tokens_json, manual_busy_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
            is_public_label, enabled, exceptions_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
};

export function getSqliteRepo(): EventRepository {
  return sqliteRepo;
}
