import type { DurationMode, EventMode, EventStatus, ParticipantStatus, ViewMode } from '../types';

export interface EventRow {
  id: string;
  host_token_hash: string;
  host_participant_id: string;
  title: string;
  mode: EventMode;
  status: EventStatus;
  search_start: string;
  search_end: string;
  day_start_min: number;
  day_end_min: number;
  duration_mode: DurationMode;
  duration_value: number;
  location: string;
  description: string;
  deadline: string | null;
  view_mode_override: ViewMode | null;
  confirmed_json: string | null;
  created_at: number;
  updated_at: number;
}

export interface ParticipantRow {
  id: string;
  event_id: string;
  name: string;
  color: string;
  status: ParticipantStatus;
  required_by_host: number;
  pin_hash: string | null;
  edit_tokens_json: string;
  manual_busy_json: string;
  created_at: number;
}

export interface RuleRow {
  id: string;
  participant_id: string;
  label: string;
  days_json: string;
  start_min: number;
  end_min: number;
  is_public_label: number;
  enabled: number;
  exceptions_json: string;
  created_at: number;
}

export interface EventRepository {
  insertEventAndHost(eventRow: EventRow, hostParticipantRow: ParticipantRow): Promise<void>;
  getEventById(eventId: string): Promise<EventRow | undefined>;
  getParticipantsByEventId(eventId: string): Promise<ParticipantRow[]>;
  getParticipantById(eventId: string, participantId: string): Promise<ParticipantRow | undefined>;
  getRulesByParticipantIds(participantIds: string[]): Promise<RuleRow[]>;
  countParticipants(eventId: string): Promise<number>;
  updateEventRow(
    eventId: string,
    fields: {
      title: string;
      location: string;
      description: string;
      search_start: string;
      search_end: string;
      day_start_min: number;
      day_end_min: number;
      duration_mode: DurationMode;
      duration_value: number;
      deadline: string | null;
      view_mode_override: ViewMode | null;
      updated_at: number;
    }
  ): Promise<void>;
  updateEventConfirmed(
    eventId: string,
    status: EventStatus,
    confirmedJson: string | null,
    updatedAt: number
  ): Promise<void>;
  insertParticipant(row: ParticipantRow): Promise<void>;
  updateParticipantTokens(participantId: string, editTokensJson: string): Promise<void>;
  updateParticipantAndRules(
    eventId: string,
    participantId: string,
    participantPatch: {
      name: string;
      color: string;
      status: ParticipantStatus;
      required_by_host: number;
      manual_busy_json: string;
    },
    newRules: RuleRow[] | undefined,
    updatedAt: number
  ): Promise<void>;
  deleteParticipant(eventId: string, participantId: string, updatedAt: number): Promise<void>;
  notifyEventUpdated(eventId: string): Promise<void>;
}
