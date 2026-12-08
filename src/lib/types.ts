export type EventMode = 'dateOnly' | 'timeSlot';
export type EventStatus = 'polling' | 'confirmed';
export type DurationMode = 'fixed' | 'flexible';
export type ParticipantStatus = 'pending' | 'responded';
export type ViewMode = 'bars' | 'heatmap';
export type Lang = 'en' | 'zh';
export type ThemeMode = 'dark' | 'light';

export interface RecurringRule {
  id: string;
  label: string;
  days: number[]; // 0 = Mon .. 6 = Sun
  startMin: number;
  endMin: number;
  isPublicLabel: boolean;
  enabled: boolean;
  exceptions: string[];
}

export interface ParticipantDTO {
  id: string;
  eventId: string;
  name: string;
  color: string;
  status: ParticipantStatus;
  requiredByHost: boolean;
  hasPin: boolean;
  manualBusy: string[];
  recurringRules: RecurringRule[];
  createdAt: number;
}

export interface ConfirmedWindow {
  dateStart: string;
  dateEnd: string;
  startMin: number | null;
  endMin: number | null;
  keys: string[];
  freeCount: number;
  respondedCount: number;
  busyNames: string[];
}

export interface EventDTO {
  id: string;
  hostParticipantId: string;
  hostName: string;
  title: string;
  mode: EventMode;
  status: EventStatus;
  searchStart: string;
  searchEnd: string;
  dayStartMin: number;
  dayEndMin: number;
  durationMode: DurationMode;
  durationValue: number;
  location: string;
  description: string;
  deadline: string | null;
  viewModeOverride: ViewMode | null;
  confirmed: ConfirmedWindow | null;
  createdAt: number;
  updatedAt: number;
}

export interface EventResponseDTO {
  event: EventDTO;
  participants: ParticipantDTO[];
  viewer: {
    isHost: boolean;
    participantId: string | null;
  };
}

export interface ConsensusMatch {
  id: string;
  keys: string[];
  dateStart: string;
  dateEnd: string;
  startMin: number | null;
  endMin: number | null;
  unitCount: number;
  freeCount: number;
  respondedCount: number;
  busyIds: string[];
  busyNames: string[];
  title: string;
  subLabel: string;
}

export interface ConsensusResult {
  matches: ConsensusMatch[];
  respondedCount: number;
  pendingCount: number;
  requiredCount: number;
}

export interface SavedRoutine {
  label: string;
  days: number[];
  startMin: number;
  endMin: number;
  isPublicLabel: boolean;
  enabled: boolean;
}

export interface RecentEvent {
  id: string;
  title: string;
  mode: EventMode;
  searchStart: string;
  searchEnd: string;
  status: EventStatus;
  visitedAt: number;
}
