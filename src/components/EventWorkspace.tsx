'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { Alert, Button, Card, cx } from '@/components/ui';
import { CalendarPanel } from './event/CalendarPanel';
import { ConfirmSliceModal } from './event/ConfirmSliceModal';
import { ConsensusStrip } from './event/ConsensusStrip';
import { EditEventModal } from './event/EditEventModal';
import { JoinModal } from './event/JoinModal';
import { MyScheduleTab } from './event/MyScheduleTab';
import { ParticipantsTab } from './event/ParticipantsTab';
import { TopBar } from './event/TopBar';
import { computeConsensus, ruleCoversCell } from '@/lib/consensus';
import { getDateRangeArray, parseCellKey } from '@/lib/dates';
import {
  loadEventCreds,
  loadSavedRoutines,
  recordRecentEvent,
  saveEventCreds,
  saveRoutines,
  saveStoredProfile,
} from '@/lib/localProfile';
import { getBrowserSupabaseClient } from '@/lib/supabaseClient';
import type {
  ConsensusMatch,
  DurationMode,
  EventResponseDTO,
  ParticipantDTO,
  RecurringRule,
  SavedRoutine,
  ViewMode,
} from '@/lib/types';

interface EventWorkspaceProps {
  eventId: string;
  initialData: EventResponseDTO;
}

interface ToastItem {
  id: number;
  msg: string;
  tone: 'info' | 'success' | 'warning';
}

export function EventWorkspace({ eventId, initialData }: EventWorkspaceProps) {
  const { lang, t } = useAppPreferences();
  const [data, setData] = useState<EventResponseDTO>(initialData);
  const [rightTab, setRightTab] = useState<'participants' | 'mySchedule'>('participants');
  const [mobileTab, setMobileTab] = useState<'calendar' | 'participants' | 'mySchedule'>('calendar');

  const [viewMode, setViewMode] = useState<ViewMode>(
    initialData.event.viewModeOverride || (initialData.participants.length > 8 ? 'heatmap' : 'bars')
  );
  const autoSwitchedRef = useRef(initialData.participants.length > 8);

  const [hoverSpotlightId, setHoverSpotlightId] = useState<string | null>(null);
  const [pinnedSpotlightId, setPinnedSpotlightId] = useState<string | null>(null);
  const [previewMatchId, setPreviewMatchId] = useState<string | null>(null);
  const [localRequiredOverrides, setLocalRequiredOverrides] = useState<Record<string, boolean>>({});
  const [savedRoutines, setSavedRoutines] = useState<SavedRoutine[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [confirmSliceCandidate, setConfirmSliceCandidate] = useState<ConsensusMatch | null>(null);

  const [creds, setCreds] = useState<{ hostToken?: string; participantToken?: string; participantId?: string }>({});
  const credsRef = useRef(creds);
  credsRef.current = creds;

  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    active: boolean;
    action: 'paint-manual' | 'erase-manual' | 'add-exception' | 'remove-exception' | null;
    startKey: string | null;
    lastKey: string | null;
    snapshotManual: string[];
    snapshotRules: RecurringRule[];
  }>({
    active: false,
    action: null,
    startKey: null,
    lastKey: null,
    snapshotManual: [],
    snapshotRules: [],
  });

  const showToast = useCallback((msg: string, tone: 'info' | 'success' | 'warning' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, msg, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2800);
  }, []);

  const fetchEvent = useCallback(
    async (overrideCreds?: { hostToken?: string; participantToken?: string }) => {
      if (dragRef.current.active) return;
      const activeCreds = overrideCreds || credsRef.current;
      const headers: Record<string, string> = {};
      if (activeCreds.hostToken) headers['x-host-token'] = activeCreds.hostToken;
      if (activeCreds.participantToken) headers['x-participant-token'] = activeCreds.participantToken;

      try {
        const res = await fetch(`/api/events/${eventId}`, { headers, cache: 'no-store' });
        if (!res.ok) return;
        const fresh = (await res.json()) as EventResponseDTO;
        setData(fresh);

        if (fresh.participants.length > 8 && !autoSwitchedRef.current) {
          autoSwitchedRef.current = true;
          setViewMode('heatmap');
          showToast(t('toastAutoHeatmap'), 'warning');
        } else if (fresh.participants.length <= 8 && autoSwitchedRef.current) {
          autoSwitchedRef.current = false;
        }
      } catch {
        // Ignore transient network errors during background poll
      }
    },
    [eventId, showToast, t]
  );

  // Initialize credentials, ?host= token capture, saved routines, and initial personalized fetch
  useEffect(() => {
    setSavedRoutines(loadSavedRoutines());

    let loadedCreds = loadEventCreds(eventId);
    const params = new URLSearchParams(window.location.search);
    const urlHostToken = params.get('host');
    if (urlHostToken) {
      loadedCreds = saveEventCreds(eventId, { hostToken: urlHostToken });
      params.delete('host');
      const cleanQuery = params.toString();
      const nextUrl = cleanQuery ? `${window.location.pathname}?${cleanQuery}` : window.location.pathname;
      window.history.replaceState({}, '', nextUrl);
    }

    setCreds(loadedCreds);
    credsRef.current = loadedCreds;

    recordRecentEvent({
      id: eventId,
      title: initialData.event.title,
      mode: initialData.event.mode,
      searchStart: initialData.event.searchStart,
      searchEnd: initialData.event.searchEnd,
      status: initialData.event.status,
      visitedAt: Date.now(),
    });

    if (loadedCreds.hostToken || loadedCreds.participantToken) {
      fetchEvent(loadedCreds);
    } else {
      // First-time visitor with no credentials on this browser -> show lightweight Join modal
      setShowJoinModal(true);
    }
  }, [eventId]);

  // Keep Recent Events synced when title/dates/status change
  useEffect(() => {
    recordRecentEvent({
      id: data.event.id,
      title: data.event.title,
      mode: data.event.mode,
      searchStart: data.event.searchStart,
      searchEnd: data.event.searchEnd,
      status: data.event.status,
      visitedAt: Date.now(),
    });
  }, [data.event.id, data.event.title, data.event.mode, data.event.searchStart, data.event.searchEnd, data.event.status]);

  // Subscribe to live updates (Supabase Realtime when configured, else local SSE)
  useEffect(() => {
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

    const es = new EventSource(`/api/events/${eventId}/stream`);
    es.addEventListener('updated', () => {
      fetchEvent();
    });
    return () => {
      es.close();
    };
  }, [eventId, fetchEvent]);

  const activeUser = useMemo(() => {
    if (!data.viewer.participantId) return null;
    return data.participants.find((p) => p.id === data.viewer.participantId) || null;
  }, [data.participants, data.viewer.participantId]);

  const effectiveRequiredIds = useMemo(() => {
    const set = new Set<string>();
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
  }, [data.participants, data.viewer.isHost, localRequiredOverrides]);

  const consensus = useMemo(
    () => computeConsensus(data.event, data.participants, effectiveRequiredIds, lang, t),
    [data.event, data.participants, effectiveRequiredIds, lang, t]
  );

  const previewMatch = useMemo(() => {
    if (data.event.status !== 'polling' || !previewMatchId) return null;
    return consensus.matches.find((m) => m.id === previewMatchId) || null;
  }, [data.event.status, previewMatchId, consensus.matches]);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (credsRef.current.hostToken) h['x-host-token'] = credsRef.current.hostToken;
    if (credsRef.current.participantToken) h['x-participant-token'] = credsRef.current.participantToken;
    return h;
  }, []);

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
      try {
        const res = await fetch(`/api/events/${eventId}/participants/${pid}`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          showToast(t('toastActionFailed'), 'warning');
          fetchEvent();
          return false;
        }
        const updated = (await res.json()) as EventResponseDTO;
        setData(updated);
        return true;
      } catch {
        showToast(t('toastActionFailed'), 'warning');
        fetchEvent();
        return false;
      }
    },
    [authHeaders, eventId, fetchEvent, showToast, t]
  );

  // Drag Painting Helpers
  const computeDragSpanKeys = useCallback(
    (startKey: string, endKey: string): string[] => {
      if (data.event.mode === 'dateOnly') {
        const a = startKey <= endKey ? startKey : endKey;
        const b = startKey <= endKey ? endKey : startKey;
        return getDateRangeArray(a, b).filter((d) => d >= data.event.searchStart && d <= data.event.searchEnd);
      }
      const s = parseCellKey('timeSlot', startKey);
      const e = parseCellKey('timeSlot', endKey);
      const dMin = s.dateStr <= e.dateStr ? s.dateStr : e.dateStr;
      const dMax = s.dateStr <= e.dateStr ? e.dateStr : s.dateStr;
      const mMin = Math.min(s.minute ?? 0, e.minute ?? 0);
      const mMax = Math.max(s.minute ?? 0, e.minute ?? 0);
      const keys: string[] = [];
      for (const d of getDateRangeArray(dMin, dMax)) {
        if (d < data.event.searchStart || d > data.event.searchEnd) continue;
        for (let m = mMin; m <= mMax; m += 30) {
          if (m >= data.event.dayStartMin && m < data.event.dayEndMin) {
            keys.push(`${d}|${m}`);
          }
        }
      }
      return keys;
    },
    [data.event]
  );

  const applyDragOptimistically = useCallback(
    (endKey: string) => {
      const dr = dragRef.current;
      if (!dr.active || !dr.startKey || !dr.action || !activeUser) return;

      const spanKeys = computeDragSpanKeys(dr.startKey, endKey);
      const nextManual = new Set(dr.snapshotManual);
      const nextRules = dr.snapshotRules.map((r) => ({ ...r, exceptions: [...r.exceptions] }));

      for (const k of spanKeys) {
        const { dateStr, minute } = parseCellKey(data.event.mode, k);
        if (dr.action === 'paint-manual') {
          nextManual.add(k);
        } else if (dr.action === 'erase-manual') {
          nextManual.delete(k);
        } else if (dr.action === 'add-exception') {
          for (const rule of nextRules) {
            if (!rule.enabled) continue;
            if (ruleCoversCell(data.event.mode, rule, dateStr, minute) && !rule.exceptions.includes(k)) {
              rule.exceptions.push(k);
            }
          }
        } else if (dr.action === 'remove-exception') {
          for (const rule of nextRules) {
            if (!rule.enabled) continue;
            if (ruleCoversCell(data.event.mode, rule, dateStr, minute)) {
              rule.exceptions = rule.exceptions.filter((ex) => ex !== k);
            }
          }
        }
      }

      const nextManualArr = [...nextManual];
      setData((prev) => ({
        ...prev,
        participants: prev.participants.map((p) =>
          p.id === activeUser.id ? { ...p, manualBusy: nextManualArr, recurringRules: nextRules } : p
        ),
      }));
    },
    [activeUser, computeDragSpanKeys, data.event.mode]
  );

  const handleCellDragStart = useCallback(
    (key: string) => {
      if (!activeUser) return;
      const { dateStr, minute } = parseCellKey(data.event.mode, key);
      const isManual = activeUser.manualBusy.includes(key);
      let hasActiveRule = false;
      let hasExceptedRule = false;

      for (const rule of activeUser.recurringRules) {
        if (!rule.enabled) continue;
        if (ruleCoversCell(data.event.mode, rule, dateStr, minute)) {
          if (rule.exceptions.includes(key)) hasExceptedRule = true;
          else hasActiveRule = true;
        }
      }

      let action: 'paint-manual' | 'erase-manual' | 'add-exception' | 'remove-exception' = 'paint-manual';
      if (hasActiveRule) action = 'add-exception';
      else if (hasExceptedRule && !isManual) action = 'remove-exception';
      else if (isManual) action = 'erase-manual';

      dragRef.current = {
        active: true,
        action,
        startKey: key,
        lastKey: key,
        snapshotManual: [...activeUser.manualBusy],
        snapshotRules: activeUser.recurringRules.map((r) => ({ ...r, exceptions: [...r.exceptions] })),
      };
      setIsDragging(true);
      applyDragOptimistically(key);
    },
    [activeUser, applyDragOptimistically, data.event.mode]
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
      dr.active = false;
      dr.action = null;
      dr.startKey = null;
      dr.lastKey = null;
      setIsDragging(false);

      if (action === 'add-exception') showToast(t('toastMarkedException'), 'info');
      else if (action === 'remove-exception') showToast(t('toastRestoredSlot'), 'info');

      if (activeUser) {
        persistParticipantUpdate(activeUser.id, {
          manualBusy: activeUser.manualBusy,
          recurringRules: activeUser.recurringRules,
        });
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
  }, [activeUser, persistParticipantUpdate, showToast, t]);

  const handleShareLink = async () => {
    const shareUrl = `${window.location.origin}/e/${eventId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // ignore clipboard restrictions
    }
    showToast(t('toastCopiedLink'), 'success');
  };

  const handleCopyHostLink = async () => {
    if (!creds.hostToken) return;
    const hostUrl = `${window.location.origin}/e/${eventId}?host=${encodeURIComponent(creds.hostToken)}`;
    try {
      await navigator.clipboard.writeText(hostUrl);
    } catch {
      // ignore
    }
    showToast(t('toastCopiedHostLink'), 'success');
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
        headers: authHeaders(),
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

  const handleToggleDurationMode = async () => {
    if (!data.viewer.isHost) return;
    const nextMode: DurationMode = data.event.durationMode === 'fixed' ? 'flexible' : 'fixed';
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: 'PATCH',
        headers: authHeaders(),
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

  const executeConfirmKeys = async (keys: string[]) => {
    try {
      const res = await fetch(`/api/events/${eventId}/confirm`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ keys }),
      });
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return;
      }
      const updated = (await res.json()) as EventResponseDTO;
      setData(updated);
      setPreviewMatchId(null);
      setConfirmSliceCandidate(null);
      showToast(t('toastConfirmed'), 'success');
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleConfirmMatch = (match: ConsensusMatch) => {
    if (!data.viewer.isHost) return;
    if (data.event.durationMode === 'fixed' && match.unitCount > data.event.durationValue) {
      setConfirmSliceCandidate(match);
      return;
    }
    executeConfirmKeys(match.keys);
  };

  const handleUnlockEvent = async () => {
    if (!data.viewer.isHost) return;
    try {
      const res = await fetch(`/api/events/${eventId}/unlock`, {
        method: 'POST',
        headers: authHeaders(),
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

  const handleJoinGuest = async (name: string, color: string, pin: string | null) => {
    try {
      const res = await fetch(`/api/events/${eventId}/participants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, color, pin }),
      });
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return;
      }
      const result = await res.json();
      const nextCreds = saveEventCreds(eventId, {
        participantId: result.participantId,
        participantToken: result.participantToken,
      });
      setCreds(nextCreds);
      credsRef.current = nextCreds;
      saveStoredProfile({ name, color });
      setShowJoinModal(false);
      setRightTab('mySchedule');
      setMobileTab('mySchedule');
      await fetchEvent(nextCreds);
      showToast(t('toastJoinedGuest', { name }), 'success');
    } catch {
      showToast(t('toastActionFailed'), 'warning');
    }
  };

  const handleRejoin = async (participantId: string, pin: string | null): Promise<boolean> => {
    try {
      const res = await fetch(`/api/events/${eventId}/rejoin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participantId, pin }),
      });
      if (res.status === 401) {
        showToast(t('toastWrongPin'), 'warning');
        return false;
      }
      if (!res.ok) {
        showToast(t('toastActionFailed'), 'warning');
        return false;
      }
      const result = await res.json();
      const nextCreds = saveEventCreds(eventId, {
        participantId: result.participantId,
        participantToken: result.participantToken,
      });
      setCreds(nextCreds);
      credsRef.current = nextCreds;
      const rejoinedUser = result.state?.participants?.find((p: ParticipantDTO) => p.id === result.participantId);
      if (rejoinedUser) {
        saveStoredProfile({ name: rejoinedUser.name, color: rejoinedUser.color });
      }
      setShowJoinModal(false);
      await fetchEvent(nextCreds);
      showToast(t('toastRejoined', { name: rejoinedUser?.name || '' }), 'success');
      return true;
    } catch {
      showToast(t('toastActionFailed'), 'warning');
      return false;
    }
  };

  const handleToggleRequired = (p: ParticipantDTO) => {
    if (data.viewer.isHost) {
      const nextReq = !p.requiredByHost;
      setData((prev) => ({
        ...prev,
        participants: prev.participants.map((x) => (x.id === p.id ? { ...x, requiredByHost: nextReq } : x)),
      }));
      persistParticipantUpdate(p.id, { requiredByHost: nextReq });
    } else {
      setLocalRequiredOverrides((prev) => {
        const cur = Object.prototype.hasOwnProperty.call(prev, p.id) ? prev[p.id] : p.requiredByHost;
        return { ...prev, [p.id]: !cur };
      });
    }
    setPreviewMatchId(null);
  };

  const handleRemoveParticipant = async (pid: string) => {
    if (!data.viewer.isHost) return;
    try {
      const res = await fetch(`/api/events/${eventId}/participants/${pid}`, {
        method: 'DELETE',
        headers: authHeaders(),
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

  const handleSaveBrowserRoutine = (rules: RecurringRule[]) => {
    if (rules.length === 0) {
      showToast(t('toastAddRuleFirst'), 'warning');
      return;
    }
    const payload: SavedRoutine[] = rules.map((r) => ({
      label: r.label,
      days: [...r.days],
      startMin: r.startMin,
      endMin: r.endMin,
      isPublicLabel: r.isPublicLabel,
      enabled: r.enabled,
    }));
    saveRoutines(payload);
    setSavedRoutines(payload);
    showToast(t('toastSavedRoutine'), 'success');
  };

  const handleApplyBrowserRoutine = () => {
    if (!activeUser || savedRoutines.length === 0) return;
    const added: RecurringRule[] = savedRoutines.map((sr) => {
      const startMin = Math.max(
        data.event.dayStartMin,
        Math.min(data.event.dayEndMin - 30, sr.startMin ?? data.event.dayStartMin)
      );
      const endMin = Math.max(startMin + 30, Math.min(data.event.dayEndMin, sr.endMin ?? data.event.dayEndMin));
      return {
        id: `r-saved-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: sr.label || t('recurringBusyFallback'),
        days: [...sr.days],
        startMin: data.event.mode === 'dateOnly' ? data.event.dayStartMin : startMin,
        endMin: data.event.mode === 'dateOnly' ? data.event.dayEndMin : endMin,
        isPublicLabel: !!sr.isPublicLabel,
        enabled: sr.enabled !== false,
        exceptions: [],
      };
    });
    const nextRules = [...activeUser.recurringRules, ...added];
    setData((prev) => ({
      ...prev,
      participants: prev.participants.map((p) => (p.id === activeUser.id ? { ...p, recurringRules: nextRules } : p)),
    }));
    persistParticipantUpdate(activeUser.id, { recurringRules: nextRules });
    showToast(t('toastAppliedRoutine', { n: added.length }), 'success');
  };

  const spotlightId = hoverSpotlightId || pinnedSpotlightId;

  const calendarSection = (
    <div className="space-y-3.5 min-w-0">
      <ConsensusStrip
        event={data.event}
        consensus={consensus}
        isHost={data.viewer.isHost}
        previewMatchId={previewMatchId}
        onTogglePreview={(id) => setPreviewMatchId((prev) => (prev === id ? null : id))}
        onClearPreview={() => setPreviewMatchId(null)}
        onConfirmMatch={handleConfirmMatch}
        onUnlockEvent={handleUnlockEvent}
        onToggleDurationMode={handleToggleDurationMode}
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
      savedRoutines={savedRoutines}
      onOpenJoinModal={() => setShowJoinModal(true)}
      onUpdateProfile={(name, color) => {
        if (!activeUser) return;
        saveStoredProfile({ name, color });
        setData((prev) => ({
          ...prev,
          participants: prev.participants.map((p) => (p.id === activeUser.id ? { ...p, name, color } : p)),
        }));
        persistParticipantUpdate(activeUser.id, { name, color }).then((ok) => {
          if (ok) showToast(t('toastProfileSaved'), 'success');
        });
      }}
      onConfirmAvailability={() => {
        if (!activeUser) return;
        setData((prev) => ({
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === activeUser.id ? { ...p, status: 'responded' } : p
          ),
        }));
        persistParticipantUpdate(activeUser.id, { status: 'responded' }).then((ok) => {
          if (ok) showToast(t('toastMovedJoined', { name: activeUser.name }), 'success');
        });
      }}
      onMarkAllFree={() => {
        if (!activeUser) return;
        setData((prev) => ({
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === activeUser.id ? { ...p, status: 'responded', manualBusy: [], recurringRules: [] } : p
          ),
        }));
        persistParticipantUpdate(activeUser.id, { status: 'responded', manualBusy: [], recurringRules: [] }).then(
          (ok) => {
            if (ok) showToast(t('toastMarkedAllFree', { name: activeUser.name }), 'success');
          }
        );
      }}
      onUpdateSchedule={(nextManualBusy, nextRules) => {
        if (!activeUser) return;
        setData((prev) => ({
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === activeUser.id ? { ...p, manualBusy: nextManualBusy, recurringRules: nextRules } : p
          ),
        }));
        persistParticipantUpdate(activeUser.id, { manualBusy: nextManualBusy, recurringRules: nextRules });
      }}
      onSaveBrowserRoutine={handleSaveBrowserRoutine}
      onApplyBrowserRoutine={handleApplyBrowserRoutine}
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
        isHost={data.viewer.isHost}
        onShareLink={handleShareLink}
        onOpenEdit={() => setShowEditModal(true)}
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
          participants={data.participants}
          onClose={() => setShowJoinModal(false)}
          onJoin={handleJoinGuest}
          onRejoin={handleRejoin}
        />
      )}

      {showEditModal && data.viewer.isHost && (
        <EditEventModal
          event={data.event}
          hostToken={creds.hostToken || null}
          onClose={() => setShowEditModal(false)}
          onSave={handleSaveEventEdits}
          onCopyHostLink={handleCopyHostLink}
          onToast={showToast}
        />
      )}

      {confirmSliceCandidate && data.viewer.isHost && (
        <ConfirmSliceModal
          event={data.event}
          candidate={confirmSliceCandidate}
          onClose={() => setConfirmSliceCandidate(null)}
          onPickKeys={executeConfirmKeys}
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
