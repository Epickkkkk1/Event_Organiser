'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { SignInGate } from '@/components/SignInGate';
import { Alert, Button, Card, Skeleton, cx } from '@/components/ui';
import { CalendarPanel } from './event/CalendarPanel';
import { ConfirmSliceModal } from './event/ConfirmSliceModal';
import { ConsensusStrip } from './event/ConsensusStrip';
import { DiscordEventModal } from './event/DiscordEventModal';
import { EditEventModal } from './event/EditEventModal';
import { JoinModal } from './event/JoinModal';
import { MyScheduleTab } from './event/MyScheduleTab';
import { ParticipantsTab } from './event/ParticipantsTab';
import { TopBar } from './event/TopBar';
import { computeConsensus, ruleCoversCell } from '@/lib/consensus';
import { SLOT_STEP_MIN, expandSlotsRange, getDateRangeArray, parseCellKey } from '@/lib/dates';
import { isDiscordActivityContext } from '@/lib/discordActivity';
import { getBrowserSupabaseClient } from '@/lib/supabaseClient';
import type {
  ConsensusMatch,
  DurationMode,
  EventResponseDTO,
  ParticipantDTO,
  RecurringRule,
  UserRoutineDTO,
  ViewMode,
} from '@/lib/types';

export type WorkspaceErrorCode =
  | 'UNAUTHENTICATED'
  | 'GUILD_RESTRICTED'
  | 'NOT_FOUND'
  | null;

interface EventWorkspaceProps {
  eventId: string;
  initialData: EventResponseDTO | null;
  initialErrorCode?: WorkspaceErrorCode;
}

interface ToastItem {
  id: number;
  msg: string;
  tone: 'info' | 'success' | 'warning';
}

export function EventWorkspace({
  eventId,
  initialData,
  initialErrorCode = null,
}: EventWorkspaceProps) {
  const router = useRouter();
  const { lang, t } = useAppPreferences();
  const { user, loading: authLoading } = useAuth();

  const [data, setData] = useState<EventResponseDTO | null>(initialData);
  const dataRef = useRef<EventResponseDTO | null>(initialData);
  dataRef.current = data;
  const [errorCode, setErrorCode] = useState<WorkspaceErrorCode>(initialErrorCode);
  const [fetchingEvent, setFetchingEvent] = useState(false);

  const [rightTab, setRightTab] = useState<'participants' | 'mySchedule'>('participants');
  const [mobileTab, setMobileTab] = useState<'calendar' | 'participants' | 'mySchedule'>('calendar');

  const [viewMode, setViewMode] = useState<ViewMode>(
    initialData?.event.viewModeOverride ||
      (initialData && initialData.participants.length > 8 ? 'heatmap' : 'bars')
  );
  const autoSwitchedRef = useRef((initialData?.participants.length ?? 0) > 8);
  const initializedViewRef = useRef(Boolean(initialData));
  const autoOpenedJoinRef = useRef(false);
  const autoOpenedScheduleRef = useRef(false);
  const prevUserIdRef = useRef<string | null>(null);

  const [hoverSpotlightId, setHoverSpotlightId] = useState<string | null>(null);
  const [pinnedSpotlightId, setPinnedSpotlightId] = useState<string | null>(null);
  const [previewMatchId, setPreviewMatchId] = useState<string | null>(null);
  const [localRequiredOverrides, setLocalRequiredOverrides] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDiscordEventModal, setShowDiscordEventModal] = useState(false);
  const [syncingDiscord, setSyncingDiscord] = useState(false);
  const [leavingEvent, setLeavingEvent] = useState(false);
  const [confirmSliceCandidate, setConfirmSliceCandidate] = useState<ConsensusMatch | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    active: boolean;
    action: 'paint-manual' | 'erase-manual' | 'add-exception' | 'remove-exception' | null;
    startKey: string | null;
    lastKey: string | null;
    snapshotManual: string[];
    snapshotRules: RecurringRule[];
    latestManual: string[] | null;
    latestRules: RecurringRule[] | null;
  }>({
    active: false,
    action: null,
    startKey: null,
    lastKey: null,
    snapshotManual: [],
    snapshotRules: [],
    latestManual: null,
    latestRules: null,
  });

  const mutationSeqRef = useRef(0);
  const inFlightMutationsRef = useRef(0);
  const queuedSchedulePatchRef = useRef<{
    pid: string;
    manualBusy: string[];
    recurringRules: RecurringRule[];
  } | null>(null);
  const flushingScheduleRef = useRef(false);
  const needsRefetchAfterMutationRef = useRef(false);
  const fetchEventRef = useRef<() => Promise<void>>(async () => {});

  const showToast = useCallback((msg: string, tone: 'info' | 'success' | 'warning' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, msg, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2800);
  }, []);

  const fetchEvent = useCallback(async () => {
    if (
      dragRef.current.active ||
      inFlightMutationsRef.current > 0 ||
      queuedSchedulePatchRef.current !== null
    ) {
      needsRefetchAfterMutationRef.current = true;
      return;
    }
    const seqAtStart = mutationSeqRef.current;
    if (dataRef.current === null) {
      setFetchingEvent(true);
    }
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.status === 401) {
        setErrorCode('UNAUTHENTICATED');
        setData(null);
        return;
      }
      if (res.status === 403) {
        setErrorCode('GUILD_RESTRICTED');
        setData(null);
        return;
      }
      if (res.status === 404) {
        setErrorCode('NOT_FOUND');
        setData(null);
        return;
      }
      if (!res.ok) return;

      const fresh = (await res.json()) as EventResponseDTO;
      if (
        dragRef.current.active ||
        inFlightMutationsRef.current > 0 ||
        queuedSchedulePatchRef.current !== null ||
        seqAtStart !== mutationSeqRef.current
      ) {
        needsRefetchAfterMutationRef.current = true;
        return;
      }
      setData(fresh);
      setErrorCode(null);

      if (!initializedViewRef.current) {
        initializedViewRef.current = true;
        const shouldHeatmap = fresh.participants.length > 8;
        autoSwitchedRef.current = shouldHeatmap;
        setViewMode(fresh.event.viewModeOverride || (shouldHeatmap ? 'heatmap' : 'bars'));
      } else if (fresh.participants.length > 8 && !autoSwitchedRef.current) {
        autoSwitchedRef.current = true;
        setViewMode('heatmap');
        showToast(t('toastAutoHeatmap'), 'warning');
      } else if (fresh.participants.length <= 8 && autoSwitchedRef.current) {
        autoSwitchedRef.current = false;
      }
    } catch {
      // Ignore transient network errors during background poll
    } finally {
      setFetchingEvent(false);
    }
  }, [eventId, showToast, t]);

  fetchEventRef.current = fetchEvent;

  // Refetch event whenever auth resolves or user changes (including auto-refetch after SignInGate)
  useEffect(() => {
    if (authLoading) return;
    const currentUserId = user?.id ?? null;

    if (!currentUserId) {
      prevUserIdRef.current = null;
      if (initialErrorCode === 'UNAUTHENTICATED') {
        setErrorCode('UNAUTHENTICATED');
        setData(null);
      }
      return;
    }

    const userChanged = prevUserIdRef.current !== currentUserId;
    prevUserIdRef.current = currentUserId;

    if (userChanged || !data || errorCode === 'UNAUTHENTICATED') {
      fetchEvent();
    }
  }, [authLoading, user?.id, data, errorCode, initialErrorCode, fetchEvent]);

  // Prompt authenticated first-time visitors who haven't joined this event yet
  useEffect(() => {
    if (!authLoading && user && data && !data.viewer.participantId && !autoOpenedJoinRef.current) {
      autoOpenedJoinRef.current = true;
      setShowJoinModal(true);
    }
  }, [authLoading, user, data]);

  // Subscribe to live updates (Supabase Realtime when configured, else local SSE)
  useEffect(() => {
    if (!data) return;

    const supabase = getBrowserSupabaseClient();
    if (supabase) {
      const channel = supabase
        .channel(`event-signals:${eventId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'event_signals',
            filter: `event_id=eq.${eventId}`,
          },
          () => {
            fetchEvent();
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }

    if (isDiscordActivityContext()) {
      const timer = window.setInterval(() => {
        fetchEvent();
      }, 10_000);
      return () => {
        window.clearInterval(timer);
      };
    }

    const es = new EventSource(`/api/events/${eventId}/stream`);
    es.addEventListener('updated', () => {
      fetchEvent();
    });
    return () => {
      es.close();
    };
  }, [Boolean(data), eventId, fetchEvent]);

  const activeUser = useMemo(() => {
    if (!data || !data.viewer.participantId) return null;
    return data.participants.find((p) => p.id === data.viewer.participantId) || null;
  }, [data]);
  const activeUserRef = useRef<ParticipantDTO | null>(activeUser);
  activeUserRef.current = activeUser;

  useEffect(() => {
    if (activeUser?.status === 'pending' && !autoOpenedScheduleRef.current) {
      autoOpenedScheduleRef.current = true;
      setRightTab('mySchedule');
    }
  }, [activeUser?.id, activeUser?.status]);

  const effectiveRequiredIds = useMemo(() => {
    const set = new Set<string>();
    if (!data) return set;
    for (const p of data.participants) {
      if (p.status !== 'responded') continue;
      if (data.viewer.isHost) {
        if (p.requiredByHost) set.add(p.id);
      } else if (Object.prototype.hasOwnProperty.call(localRequiredOverrides, p.id)) {
        if (localRequiredOverrides[p.id]) set.add(p.id);
      } else if (p.requiredByHost) {
        set.add(p.id);
      }
    }
    return set;
  }, [data, localRequiredOverrides]);

  const consensus = useMemo(() => {
    if (!data) {
      return { matches: [], respondedCount: 0, pendingCount: 0, requiredCount: 0 };
    }
    return computeConsensus(data.event, data.participants, effectiveRequiredIds, lang, t);
  }, [data, effectiveRequiredIds, lang, t]);

  const previewMatch = useMemo(() => {
    if (!data || data.event.status !== 'polling' || !previewMatchId) return null;
    return consensus.matches.find((m) => m.id === previewMatchId) || null;
  }, [data, previewMatchId, consensus.matches]);

  const flushScheduleQueue = useCallback(async () => {
    if (flushingScheduleRef.current) return;
    flushingScheduleRef.current = true;
    try {
      while (queuedSchedulePatchRef.current) {
        const job = queuedSchedulePatchRef.current;
        queuedSchedulePatchRef.current = null;
        const mySeq = mutationSeqRef.current;
        inFlightMutationsRef.current += 1;
        try {
          const res = await fetch(`/api/events/${eventId}/participants/${job.pid}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              manualBusy: job.manualBusy,
              recurringRules: job.recurringRules,
            }),
          });
          if (!res.ok) {
            if (!queuedSchedulePatchRef.current && mySeq === mutationSeqRef.current) {
              showToast(t('toastActionFailed'), 'warning');
              needsRefetchAfterMutationRef.current = true;
            }
          } else {
            const updated = (await res.json()) as EventResponseDTO;
            if (!queuedSchedulePatchRef.current && mySeq === mutationSeqRef.current && !dragRef.current.active) {
              setData(updated);
            }
          }
        } catch {
          if (!queuedSchedulePatchRef.current && mySeq === mutationSeqRef.current) {
            showToast(t('toastActionFailed'), 'warning');
            needsRefetchAfterMutationRef.current = true;
          }
        } finally {
          inFlightMutationsRef.current -= 1;
        }
      }
    } finally {
      flushingScheduleRef.current = false;
      if (
        needsRefetchAfterMutationRef.current &&
        !dragRef.current.active &&
        inFlightMutationsRef.current === 0 &&
        queuedSchedulePatchRef.current === null
      ) {
        needsRefetchAfterMutationRef.current = false;
        void fetchEventRef.current();
      }
    }
  }, [eventId, showToast, t]);

  const enqueueScheduleUpdate = useCallback(
    (pid: string, manualBusy: string[], recurringRules: RecurringRule[]) => {
      mutationSeqRef.current += 1;
      queuedSchedulePatchRef.current = { pid, manualBusy, recurringRules };
      void flushScheduleQueue();
    },
    [flushScheduleQueue]
  );

  const persistParticipantUpdate = useCallback(
    async (
      pid: string,
      patch: {
        name?: string;
        color?: string;
        status?: 'pending' | 'responded';
        requiredByHost?: boolean;
        manualBusy?: string[];
        recurringRules?: RecurringRule[];
      }
    ) => {
      const mySeq = ++mutationSeqRef.current;
      inFlightMutationsRef.current += 1;
      try {
        const res = await fetch(`/api/events/${eventId}/participants/${pid}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          showToast(t('toastActionFailed'), 'warning');
          needsRefetchAfterMutationRef.current = true;
          return false;
        }
        const updated = (await res.json()) as EventResponseDTO;
        if (
          mySeq === mutationSeqRef.current &&
          queuedSchedulePatchRef.current === null &&
          !dragRef.current.active
        ) {
          setData(updated);
        }
        return true;
      } catch {
        showToast(t('toastActionFailed'), 'warning');
        needsRefetchAfterMutationRef.current = true;
        return false;
      } finally {
        inFlightMutationsRef.current -= 1;
        if (
          needsRefetchAfterMutationRef.current &&
          !dragRef.current.active &&
          inFlightMutationsRef.current === 0 &&
          queuedSchedulePatchRef.current === null
        ) {
          needsRefetchAfterMutationRef.current = false;
          void fetchEventRef.current();
        }
      }
    },
    [eventId, showToast, t]
  );

  // Drag Painting Helpers
  const computeDragSpanKeys = useCallback((startKey: string, endKey: string): string[] => {
    const currentData = dataRef.current;
    if (!currentData) return [];
    if (currentData.event.mode === 'dateOnly') {
      const a = startKey <= endKey ? startKey : endKey;
      const b = startKey <= endKey ? endKey : startKey;
      return getDateRangeArray(a, b).filter(
        (d) => d >= currentData.event.searchStart && d <= currentData.event.searchEnd
      );
    }
    const s = parseCellKey('timeSlot', startKey);
    const e = parseCellKey('timeSlot', endKey);
    const dMin = s.dateStr <= e.dateStr ? s.dateStr : e.dateStr;
    const dMax = s.dateStr <= e.dateStr ? e.dateStr : s.dateStr;
    const mMin = Math.min(s.minute ?? 0, e.minute ?? 0);
    const mMax = Math.max(s.minute ?? 0, e.minute ?? 0);
    const keys: string[] = [];
    for (const d of getDateRangeArray(dMin, dMax)) {
      if (d < currentData.event.searchStart || d > currentData.event.searchEnd) continue;
      for (let m = mMin; m <= mMax; m += SLOT_STEP_MIN) {
        if (m >= currentData.event.dayStartMin && m < currentData.event.dayEndMin) {
          keys.push(`${d}|${m}`);
        }
      }
    }
    return keys;
  }, []);

  const applyDragOptimistically = useCallback(
    (endKey: string) => {
      const dr = dragRef.current;
      const currentUser = activeUserRef.current;
      const currentData = dataRef.current;
      if (!dr.active || !dr.startKey || !dr.action || !currentUser || !currentData) return;

      const spanKeys = computeDragSpanKeys(dr.startKey, endKey);
      const nextManual = new Set(dr.snapshotManual);
      const nextRules = dr.snapshotRules.map((r) => ({ ...r, exceptions: [...r.exceptions] }));

      for (const k of spanKeys) {
        const { dateStr, minute } = parseCellKey(currentData.event.mode, k);
        if (dr.action === 'paint-manual') {
          nextManual.add(k);
        } else if (dr.action === 'erase-manual') {
          nextManual.delete(k);
        } else if (dr.action === 'add-exception') {
          for (const rule of nextRules) {
            if (!rule.enabled) continue;
            if (
              ruleCoversCell(currentData.event.mode, rule, dateStr, minute) &&
              !rule.exceptions.includes(k) &&
              !rule.exceptions.includes(dateStr)
            ) {
              rule.exceptions.push(k);
            }
          }
        } else if (dr.action === 'remove-exception') {
          for (const rule of nextRules) {
            if (!rule.enabled) continue;
            if (ruleCoversCell(currentData.event.mode, rule, dateStr, minute)) {
              if (currentData.event.mode === 'timeSlot' && rule.exceptions.includes(dateStr)) {
                const expanded = expandSlotsRange(
                  dateStr,
                  Math.max(currentData.event.dayStartMin, rule.startMin),
                  Math.min(currentData.event.dayEndMin, rule.endMin),
                  SLOT_STEP_MIN
                );
                rule.exceptions = rule.exceptions.filter((ex) => ex !== dateStr);
                for (const slot of expanded) {
                  if (slot !== k && !rule.exceptions.includes(slot)) {
                    rule.exceptions.push(slot);
                  }
                }
              } else {
                rule.exceptions = rule.exceptions.filter((ex) => ex !== k);
              }
            }
          }
        }
      }

      const nextManualArr = [...nextManual];
      dr.latestManual = nextManualArr;
      dr.latestRules = nextRules;
      mutationSeqRef.current += 1;
      setData((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.id === currentUser.id
                  ? { ...p, manualBusy: nextManualArr, recurringRules: nextRules }
                  : p
              ),
            }
          : prev
      );
    },
    [computeDragSpanKeys]
  );

  const handleCellDragStart = useCallback(
    (key: string) => {
      const currentUser = activeUserRef.current;
      const currentData = dataRef.current;
      if (!currentUser || !currentData) return;
      const { dateStr, minute } = parseCellKey(currentData.event.mode, key);
      const isManual = currentUser.manualBusy.includes(key);
      let hasActiveRule = false;
      let hasExceptedRule = false;

      for (const rule of currentUser.recurringRules) {
        if (!rule.enabled) continue;
        if (ruleCoversCell(currentData.event.mode, rule, dateStr, minute)) {
          if (rule.exceptions.includes(key) || rule.exceptions.includes(dateStr)) {
            hasExceptedRule = true;
          } else {
            hasActiveRule = true;
          }
        }
      }

      let action: 'paint-manual' | 'erase-manual' | 'add-exception' | 'remove-exception' =
        'paint-manual';
      if (hasActiveRule) action = 'add-exception';
      else if (hasExceptedRule && !isManual) action = 'remove-exception';
      else if (isManual) action = 'erase-manual';

      dragRef.current = {
        active: true,
        action,
        startKey: key,
        lastKey: key,
        snapshotManual: [...currentUser.manualBusy],
        snapshotRules: currentUser.recurringRules.map((r) => ({
          ...r,
          exceptions: [...r.exceptions],
        })),
        latestManual: null,
        latestRules: null,
      };
      setIsDragging(true);
      applyDragOptimistically(key);
    },
    [applyDragOptimistically]
  );

  const handleCellDragMove = useCallback(
    (key: string) => {
      if (!dragRef.current.active || dragRef.current.lastKey === key) return;
      dragRef.current.lastKey = key;
      applyDragOptimistically(key);
    },
    [applyDragOptimistically]
  );

  useEffect(() => {
    const finishDrag = () => {
      const dr = dragRef.current;
      if (!dr.active) return;
      const action = dr.action;
      const manualToSave = dr.latestManual;
      const rulesToSave = dr.latestRules;
      dr.active = false;
      dr.action = null;
      dr.startKey = null;
      dr.lastKey = null;
      dr.latestManual = null;
      dr.latestRules = null;
      setIsDragging(false);

      if (action === 'add-exception') showToast(t('toastMarkedException'), 'info');
      else if (action === 'remove-exception') showToast(t('toastRestoredSlot'), 'info');

      const currentUser = activeUserRef.current;
      if (currentUser && manualToSave !== null && rulesToSave !== null) {
        enqueueScheduleUpdate(currentUser.id, manualToSave, rulesToSave);
      }
    };

    window.addEventListener('mouseup', finishDrag);
    window.addEventListener('touchend', finishDrag);
    window.addEventListener('touchcancel', finishDrag);
    return () => {
      window.removeEventListener('mouseup', finishDrag);
      window.removeEventListener('touchend', finishDrag);
      window.removeEventListener('touchcancel', finishDrag);
    };
  }, [enqueueScheduleUpdate, showToast, t]);

  const handleShareLink = async () => {
    const shareUrl = `${window.location.origin}/e/${eventId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // ignore clipboard restrictions
    }
    showToast(t('toastCopiedLink'), 'success');
  };

  const handleSaveEventEdits = async (patch: {
    title: string;
    location: string;
    description: string;
    searchStart: string;
    searchEnd: string;
    dayStartMin: number;
    dayEndMin: number;
    durationMode: DurationMode;
    durationValue: number;
    deadline: string | null;
  }) => {
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return;
      }
      const updated = (await res.json()) as EventResponseDTO;
      setData(updated);
      setPreviewMatchId(null);
      setShowEditModal(false);
      showToast(t('toastUpdatedEvent'), 'success');
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleDeleteEvent = async () => {
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return;
      }
      setShowEditModal(false);
      showToast(t('toastDeletedEvent'), 'success');
      router.push('/');
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleToggleDurationMode = async () => {
    if (!data || !data.viewer.isHost) return;
    const nextMode: DurationMode = data.event.durationMode === 'fixed' ? 'flexible' : 'fixed';
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ durationMode: nextMode }),
      });
      if (res.ok) {
        const updated = (await res.json()) as EventResponseDTO;
        setData(updated);
        setPreviewMatchId(null);
      }
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const executeConfirmKeys = async (keys: string[], closeModal = true): Promise<boolean> => {
    try {
      const res = await fetch(`/api/events/${eventId}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ keys }),
      });
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return false;
      }
      const updated = (await res.json()) as EventResponseDTO;
      setData(updated);
      setPreviewMatchId(null);
      if (closeModal) {
        setConfirmSliceCandidate(null);
      }
      showToast(t('toastConfirmed'), 'success');
      return true;
    } catch {
      showToast(t('toastActionFailed'), 'warning');
      return false;
    }
  };

  const handleConfirmMatch = (match: ConsensusMatch) => {
    if (!data || !data.viewer.isHost) return;
    const targetUnits =
      data.event.mode === 'timeSlot'
        ? data.event.durationValue * (30 / SLOT_STEP_MIN)
        : data.event.durationValue;
    const needsSliceChoice =
      data.event.durationMode === 'fixed' && match.unitCount > targetUnits;
    if (needsSliceChoice || Boolean(data.event.discordGuildId)) {
      setConfirmSliceCandidate(match);
      return;
    }
    executeConfirmKeys(match.keys);
  };

  const handleUnlockEvent = async () => {
    if (!data || !data.viewer.isHost) return;
    try {
      const res = await fetch(`/api/events/${eventId}/unlock`, {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        const updated = (await res.json()) as EventResponseDTO;
        setData(updated);
        showToast(t('toastReopened'), 'info');
      }
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleSyncDiscord = async () => {
    if (!data || syncingDiscord) return;
    setSyncingDiscord(true);
    try {
      const res = await fetch(`/api/events/${eventId}/discord/sync`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = (await res.json().catch(() => null)) as {
        code?: string;
        added?: number;
        removed?: number;
        upgraded?: number;
        interestedCount?: number;
        state?: EventResponseDTO;
      } | null;

      if (!res.ok) {
        if (json?.code === 'DISCORD_EVENT_NOT_FOUND') {
          showToast(t('toastDiscordEventNotFound'), 'warning');
        } else {
          showToast(t('toastDiscordSyncFailed'), 'warning');
        }
        return;
      }

      if (json?.state) {
        setData(json.state);
      } else {
        await fetchEvent();
      }

      const added = json?.added ?? 0;
      const removed = json?.removed ?? 0;
      const upgraded = json?.upgraded ?? 0;
      const total = json?.interestedCount ?? 0;
      if (added > 0 || removed > 0 || upgraded > 0) {
        showToast(t('toastDiscordSynced', { added, removed, total }), 'success');
      } else {
        showToast(t('toastDiscordSyncNoChange', { total }), 'info');
      }
    } catch {
      showToast(t('toastDiscordSyncFailed'), 'warning');
    } finally {
      setSyncingDiscord(false);
    }
  };

  const handleJoin = async (applySavedRoutines: boolean) => {
    try {
      const res = await fetch(`/api/events/${eventId}/participants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ applySavedRoutines }),
      });
      if (res.status === 401) {
        setShowJoinModal(true);
        return;
      }
      if (res.status === 403) {
        setShowJoinModal(false);
        setErrorCode('GUILD_RESTRICTED');
        setData(null);
        return;
      }
      if (res.status === 409) {
        setShowJoinModal(false);
        await fetchEvent();
        return;
      }
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return;
      }
      setShowJoinModal(false);
      setRightTab('mySchedule');
      setMobileTab('mySchedule');
      await fetchEvent();
      const displayName = user?.globalName || user?.username || '';
      showToast(t('toastJoinedGuest', { name: displayName }), 'success');
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleToggleRequired = (p: ParticipantDTO) => {
    if (!data) return;
    if (data.viewer.isHost) {
      const nextReq = !p.requiredByHost;
      setData((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((x) =>
                x.id === p.id ? { ...x, requiredByHost: nextReq } : x
              ),
            }
          : prev
      );
      persistParticipantUpdate(p.id, { requiredByHost: nextReq });
    } else {
      setLocalRequiredOverrides((prev) => {
        const cur = Object.prototype.hasOwnProperty.call(prev, p.id)
          ? prev[p.id]
          : p.requiredByHost;
        return { ...prev, [p.id]: !cur };
      });
    }
    setPreviewMatchId(null);
  };

  const handleRemoveParticipant = async (pid: string) => {
    if (!data || !data.viewer.isHost) return;
    try {
      const res = await fetch(`/api/events/${eventId}/participants/${pid}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        const updated = (await res.json()) as EventResponseDTO;
        setData(updated);
        if (pinnedSpotlightId === pid) setPinnedSpotlightId(null);
      }
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleLeaveEvent = async () => {
    if (!data || !activeUser || data.viewer.isHost || leavingEvent) return;
    setLeavingEvent(true);
    try {
      const res = await fetch(`/api/events/${eventId}/participants/${activeUser.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return;
      }
      const updated = (await res.json()) as EventResponseDTO;
      autoOpenedJoinRef.current = true;
      setData(updated);
      if (pinnedSpotlightId === activeUser.id) setPinnedSpotlightId(null);
      setRightTab('participants');
      setMobileTab('participants');
      showToast(t('toastLeftEvent'), 'info');
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    } finally {
      setLeavingEvent(false);
    }
  };

  const handleImportSavedRoutines = async () => {
    if (!activeUser || !data) return;
    try {
      const res = await fetch('/api/me/routines', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return;
      }
      const json = (await res.json()) as { routines?: UserRoutineDTO[] };
      const enabledRoutines = (json.routines || []).filter((r) => r.enabled !== false);
      if (enabledRoutines.length === 0) {
        showToast(t('toastNoSavedRoutinesToImport'), 'warning');
        return;
      }

      const existingBySig = new Map<string, number>();
      const nextRules = activeUser.recurringRules.map((r, idx) => {
        const sig = `${r.label}|${[...r.days].sort().join(',')}|${r.startMin}|${r.endMin}`;
        if (!existingBySig.has(sig)) existingBySig.set(sig, idx);
        return { ...r, exceptions: [...r.exceptions] };
      });

      let addedCount = 0;
      let updatedExistingCount = 0;
      for (const sr of enabledRoutines) {
        const clampedStart = Math.max(
          data.event.dayStartMin,
          Math.min(data.event.dayEndMin - SLOT_STEP_MIN, sr.startMin ?? data.event.dayStartMin)
        );
        const clampedEnd = Math.max(
          clampedStart + SLOT_STEP_MIN,
          Math.min(data.event.dayEndMin, sr.endMin ?? data.event.dayEndMin)
        );
        const startMin = data.event.mode === 'dateOnly' ? data.event.dayStartMin : clampedStart;
        const endMin = data.event.mode === 'dateOnly' ? data.event.dayEndMin : clampedEnd;
        const label = sr.label || t('recurringBusyFallback');
        const sig = `${label}|${[...sr.days].sort().join(',')}|${startMin}|${endMin}`;
        const existingIdx = existingBySig.get(sig);
        if (existingIdx !== undefined) {
          const target = nextRules[existingIdx];
          let changed = false;
          const srExceptions = sr.exceptions || [];
          const missing = srExceptions.filter((ex) => !target.exceptions.includes(ex));
          if (missing.length > 0) {
            target.exceptions = [...new Set([...target.exceptions, ...missing])].sort();
            changed = true;
          }
          const nextStartDate = sr.startDate ?? null;
          const nextEndDate = sr.endDate ?? null;
          if (
            (target.startDate ?? null) !== nextStartDate ||
            (target.endDate ?? null) !== nextEndDate
          ) {
            target.startDate = nextStartDate;
            target.endDate = nextEndDate;
            changed = true;
          }
          if (changed) {
            updatedExistingCount += 1;
          }
          continue;
        }
        existingBySig.set(sig, nextRules.length);
        addedCount += 1;

        nextRules.push({
          id: `r-saved-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label,
          days: [...sr.days],
          startMin,
          endMin,
          isPublicLabel: !!sr.isPublicLabel,
          enabled: true,
          exceptions: [...(sr.exceptions || [])],
          startDate: sr.startDate ?? null,
          endDate: sr.endDate ?? null,
        });
      }

      if (addedCount === 0 && updatedExistingCount === 0) {
        showToast(t('toastImportedRoutines', { n: 0 }), 'info');
        return;
      }

      setData((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.id === activeUser.id ? { ...p, recurringRules: nextRules } : p
              ),
            }
          : prev
      );
      const ok = await persistParticipantUpdate(activeUser.id, { recurringRules: nextRules });
      if (ok) {
        showToast(
          t('toastImportedRoutines', { n: addedCount > 0 ? addedCount : updatedExistingCount }),
          'success'
        );
      }
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleSaveToMyRoutines = async (
    rules: RecurringRule[],
    options?: { silent?: boolean }
  ) => {
    if (rules.length === 0) {
      if (!options?.silent) showToast(t('toastAddRuleFirst'), 'warning');
      return;
    }
    try {
      const existingRes = await fetch('/api/me/routines', {
        credentials: 'include',
        cache: 'no-store',
      });
      const existingList: UserRoutineDTO[] = existingRes.ok
        ? ((await existingRes.json()) as { routines?: UserRoutineDTO[] }).routines || []
        : [];

      const existingSigs = new Set(
        existingList.map(
          (r) => `${r.label}|${[...r.days].sort().join(',')}|${r.startMin}|${r.endMin}`
        )
      );

      const merged = existingList.map((r) => ({
        id: r.id,
        label: r.label,
        days: r.days,
        startMin: r.startMin,
        endMin: r.endMin,
        isPublicLabel: r.isPublicLabel,
        enabled: r.enabled,
        exceptions: r.exceptions || [],
        startDate: r.startDate ?? null,
        endDate: r.endDate ?? null,
      }));

      let addedCount = 0;
      for (const r of rules) {
        const sig = `${r.label}|${[...r.days].sort().join(',')}|${r.startMin}|${r.endMin}`;
        if (existingSigs.has(sig)) continue;
        existingSigs.add(sig);
        addedCount += 1;
        merged.push({
          id: `ur-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: r.label,
          days: [...r.days],
          startMin: r.startMin,
          endMin: r.endMin,
          isPublicLabel: r.isPublicLabel,
          enabled: r.enabled,
          exceptions: r.exceptions || [],
          startDate: r.startDate ?? null,
          endDate: r.endDate ?? null,
        });
      }

      if (options?.silent && addedCount === 0) {
        return;
      }

      const putRes = await fetch('/api/me/routines', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ routines: merged }),
      });
      if (!putRes.ok) {
        if (!options?.silent) showToast(t('toastActionFailed'), 'warning');
        return;
      }
      if (!options?.silent) showToast(t('toastSavedToDbRoutines'), 'success');
    } catch {
      if (!options?.silent) showToast(t('toastActionFailed'), 'warning');
    }
  };

  if (!data) {
    if (fetchingEvent || (authLoading && initialErrorCode === 'UNAUTHENTICATED')) {
      return (
        <div className="space-y-4">
          <Skeleton className="h-28 w-full rounded-xl" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Skeleton className="h-96 w-full rounded-xl" />
            <Skeleton className="h-96 w-full rounded-xl" />
          </div>
        </div>
      );
    }

    if (errorCode === 'GUILD_RESTRICTED') {
      return (
        <div className="mx-auto max-w-xl space-y-4 py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-teal-400 dark:hover:text-teal-300 transition-colors"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('backToEvents')}</span>
          </Link>
          <Alert kind="error" title={t('guildRestrictedTitle')}>
            <div className="space-y-3">
              <p>{t('guildRestrictedDescGeneric')}</p>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/"
                  className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-100"
                >
                  {t('backToEvents')}
                </Link>
                <Link
                  href="/account"
                  className="inline-flex min-h-[36px] items-center rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-800 dark:bg-teal-600"
                >
                  {t('navAccount')}
                </Link>
              </div>
            </div>
          </Alert>
        </div>
      );
    }

    if (errorCode === 'NOT_FOUND') {
      return (
        <div className="mx-auto max-w-xl space-y-4 py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-teal-400 dark:hover:text-teal-300 transition-colors"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('backToEvents')}</span>
          </Link>
          <Alert kind="error" title={t('eventNotFoundTitle')}>
            {t('eventNotFoundDesc')}
          </Alert>
        </div>
      );
    }

    return (
      <div className="space-y-4 py-4">
        <div className="mx-auto max-w-xl">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-teal-400 dark:hover:text-teal-300 transition-colors"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('backToEvents')}</span>
          </Link>
        </div>
        <SignInGate nextPath={`/e/${eventId}`} onSignedIn={fetchEvent} />
      </div>
    );
  }

  const spotlightId = hoverSpotlightId || pinnedSpotlightId;
  const hostParticipant = data.participants.find(
    (p) => p.id === data.event.hostParticipantId
  );

  const calendarSection = (
    <div className="space-y-3.5 min-w-0">
      <ConsensusStrip
        event={data.event}
        consensus={consensus}
        isHost={data.viewer.isHost}
        previewMatchId={previewMatchId}
        syncingDiscord={syncingDiscord}
        onTogglePreview={(id) => setPreviewMatchId((prev) => (prev === id ? null : id))}
        onClearPreview={() => setPreviewMatchId(null)}
        onConfirmMatch={handleConfirmMatch}
        onUnlockEvent={handleUnlockEvent}
        onToggleDurationMode={handleToggleDurationMode}
        onSyncDiscord={handleSyncDiscord}
        onOpenDiscordEventModal={() => setShowDiscordEventModal(true)}
      />

      <CalendarPanel
        event={data.event}
        participants={data.participants}
        activeUser={activeUser}
        viewMode={viewMode}
        spotlightId={spotlightId}
        previewMatch={previewMatch}
        isDragging={isDragging}
        onSetViewMode={setViewMode}
        onClearSpotlight={() => {
          setPinnedSpotlightId(null);
          setHoverSpotlightId(null);
        }}
        onCellDragStart={handleCellDragStart}
        onCellDragMove={handleCellDragMove}
        onRequireJoin={() => setShowJoinModal(true)}
      />
    </div>
  );

  const participantsPanel = (
    <ParticipantsTab
      event={data.event}
      participants={data.participants}
      activeUser={activeUser}
      isHost={data.viewer.isHost}
      spotlightId={spotlightId}
      previewMatch={previewMatch}
      localRequiredOverrides={localRequiredOverrides}
      onHoverParticipant={setHoverSpotlightId}
      onPinSpotlight={setPinnedSpotlightId}
      onHighlightOnMobileCalendar={(pid) => {
        setPinnedSpotlightId(pid);
        setMobileTab('calendar');
      }}
      onToggleRequired={handleToggleRequired}
      onResetLocalRequired={() => {
        setLocalRequiredOverrides({});
        setPreviewMatchId(null);
      }}
      onRemoveParticipant={handleRemoveParticipant}
      onLeaveEvent={handleLeaveEvent}
      onGotoMySchedule={() => {
        setRightTab('mySchedule');
        setMobileTab('mySchedule');
      }}
      onOpenJoinModal={() => setShowJoinModal(true)}
    />
  );

  const mySchedulePanel = (
    <MyScheduleTab
      event={data.event}
      activeUser={activeUser}
      onOpenJoinModal={() => setShowJoinModal(true)}
      onUpdateProfile={(name) => {
        if (!activeUser) return;
        setData((prev) =>
          prev
            ? {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.id === activeUser.id ? { ...p, name } : p
                ),
              }
            : prev
        );
        persistParticipantUpdate(activeUser.id, { name }).then((ok) => {
          if (ok) showToast(t('toastProfileSaved'), 'success');
        });
      }}
      onConfirmAvailability={() => {
        if (!activeUser) return;
        setData((prev) =>
          prev
            ? {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.id === activeUser.id ? { ...p, status: 'responded' } : p
                ),
              }
            : prev
        );
        persistParticipantUpdate(activeUser.id, { status: 'responded' }).then((ok) => {
          if (ok) showToast(t('toastMovedJoined', { name: activeUser.name }), 'success');
        });
      }}
      onMarkAllFree={() => {
        if (!activeUser) return;
        setData((prev) =>
          prev
            ? {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.id === activeUser.id
                    ? { ...p, status: 'responded', manualBusy: [], recurringRules: [] }
                    : p
                ),
              }
            : prev
        );
        persistParticipantUpdate(activeUser.id, {
          status: 'responded',
          manualBusy: [],
          recurringRules: [],
        }).then((ok) => {
          if (ok) showToast(t('toastMarkedAllFree', { name: activeUser.name }), 'success');
        });
      }}
      onUpdateSchedule={(nextManualBusy, nextRules) => {
        if (!activeUser) return;
        setData((prev) =>
          prev
            ? {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.id === activeUser.id
                    ? { ...p, manualBusy: nextManualBusy, recurringRules: nextRules }
                    : p
                ),
              }
            : prev
        );
        enqueueScheduleUpdate(activeUser.id, nextManualBusy, nextRules);
      }}
      onImportSavedRoutines={handleImportSavedRoutines}
      onSaveToMyRoutines={handleSaveToMyRoutines}
      onToast={showToast}
    />
  );

  return (
    <div className="space-y-4">
      {!activeUser && (
        <Alert
          kind="info"
          action={
            <Button variant="primary" size="sm" onClick={() => setShowJoinModal(true)}>
              {t('joinBannerBtn')}
            </Button>
          }
        >
          {t('joinBannerGuest')}
        </Alert>
      )}

      <TopBar
        event={data.event}
        hostAvatarUrl={hostParticipant?.avatarUrl}
        hostColor={hostParticipant?.color}
        isHost={data.viewer.isHost}
        hasJoined={Boolean(activeUser)}
        leavingEvent={leavingEvent}
        syncingDiscord={syncingDiscord}
        onShareLink={handleShareLink}
        onOpenEdit={() => setShowEditModal(true)}
        onJoinEvent={() => setShowJoinModal(true)}
        onLeaveEvent={handleLeaveEvent}
        onSyncDiscord={handleSyncDiscord}
        onOpenDiscordEventModal={() => setShowDiscordEventModal(true)}
      />

      {/* Mobile 3-tab navigation (< lg), sits cleanly above AppShell's fixed bottom tab bar */}
      <div
        role="tablist"
        aria-label="Event workspace sections"
        className="grid lg:hidden grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-[#242e3d] dark:bg-[#161d27]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'calendar'}
          onClick={() => setMobileTab('calendar')}
          className={cx(
            'min-h-[44px] px-2 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
            mobileTab === 'calendar'
              ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#1d2634]'
          )}
        >
          {t('mobileTabCalendar')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'participants'}
          onClick={() => setMobileTab('participants')}
          className={cx(
            'min-h-[44px] px-2 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
            mobileTab === 'participants'
              ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#1d2634]'
          )}
        >
          {t('tabParticipants', { n: data.participants.length })}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'mySchedule'}
          onClick={() => setMobileTab('mySchedule')}
          className={cx(
            'min-h-[44px] px-2 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-1',
            mobileTab === 'mySchedule'
              ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#1d2634]'
          )}
        >
          <span>{t('tabMySchedule')}</span>
          {activeUser?.status === 'pending' && (
            <span className="inline-block w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Desktop 2-column layout (lg+) */}
      <div className="hidden lg:grid lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
        <section aria-label={t('mobileTabCalendar')}>{calendarSection}</section>
        <aside>
          <Card padding="sm" className="flex flex-col space-y-3 h-fit">
            <div
              role="tablist"
              aria-label="Sidebar panels"
              className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-[#2c384a] dark:bg-[#131922]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'participants'}
                onClick={() => setRightTab('participants')}
                className={cx(
                  'min-h-[36px] px-2 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer',
                  rightTab === 'participants'
                    ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                )}
              >
                {t('tabParticipants', { n: data.participants.length })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'mySchedule'}
                onClick={() => setRightTab('mySchedule')}
                className={cx(
                  'min-h-[36px] px-2 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-1',
                  rightTab === 'mySchedule'
                    ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                )}
              >
                <span>{t('tabMySchedule')}</span>
                {activeUser?.status === 'pending' && (
                  <span className="inline-block w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                )}
              </button>
            </div>
            {rightTab === 'participants' ? participantsPanel : mySchedulePanel}
          </Card>
        </aside>
      </div>

      {/* Mobile active tab content (< lg) */}
      <div className="lg:hidden pb-safe">
        {mobileTab === 'calendar' && calendarSection}
        {mobileTab === 'participants' && <Card padding="sm">{participantsPanel}</Card>}
        {mobileTab === 'mySchedule' && <Card padding="sm">{mySchedulePanel}</Card>}
      </div>

      {showJoinModal && (
        <JoinModal
          eventId={eventId}
          onClose={() => setShowJoinModal(false)}
          onJoin={handleJoin}
        />
      )}

      {showEditModal && data.viewer.isHost && (
        <EditEventModal
          event={data.event}
          onClose={() => setShowEditModal(false)}
          onSave={handleSaveEventEdits}
          onDelete={handleDeleteEvent}
          onToast={showToast}
        />
      )}

      {showDiscordEventModal && data.viewer.isHost && (
        <DiscordEventModal
          event={data.event}
          onClose={() => setShowDiscordEventModal(false)}
          onUpdated={async (nextState) => {
            if (nextState) {
              setData(nextState);
            } else {
              await fetchEvent();
            }
          }}
          onToast={showToast}
        />
      )}

      {confirmSliceCandidate && data.viewer.isHost && (
        <ConfirmSliceModal
          event={data.event}
          candidate={confirmSliceCandidate}
          onClose={() => setConfirmSliceCandidate(null)}
          onPickKeys={(keys) => executeConfirmKeys(keys, false)}
          onPublished={fetchEvent}
        />
      )}

      {toasts.length > 0 && (
        <div className="fixed bottom-20 right-4 md:bottom-5 z-50 flex flex-col gap-2 pointer-events-none pb-safe">
          {toasts.map((item) => {
            const dotClass =
              item.tone === 'success'
                ? 'bg-emerald-600 dark:bg-emerald-400'
                : item.tone === 'warning'
                ? 'bg-amber-500 dark:bg-amber-400'
                : 'bg-brand-700 dark:bg-teal-400';
            const borderClass =
              item.tone === 'success'
                ? 'border-emerald-300 dark:border-emerald-700'
                : item.tone === 'warning'
                ? 'border-amber-300 dark:border-amber-700'
                : 'border-brand-600/40 dark:border-teal-700';
            return (
              <div
                key={item.id}
                role="status"
                className={cx(
                  'pointer-events-auto px-3.5 py-2.5 rounded-xl bg-white border shadow-lg text-xs font-medium text-slate-900 flex items-center gap-2 dark:bg-[#161d27] dark:text-slate-100',
                  borderClass
                )}
              >
                <span className={cx('w-2 h-2 rounded-full shrink-0', dotClass)} />
                <span>{item.msg}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
