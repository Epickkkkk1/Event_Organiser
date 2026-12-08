'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { createTranslator } from '@/lib/i18n';
import { getBrowserSupabaseClient } from '@/lib/supabaseClient';
import {
  loadEventCreds,
  loadSavedRoutines,
  loadStoredProfile,
  recordRecentEvent,
  saveEventCreds,
  saveRoutines,
  saveStoredProfile,
} from '@/lib/localProfile';
import type {
  ConsensusMatch,
  DurationMode,
  EventResponseDTO,
  Lang,
  ParticipantDTO,
  RecurringRule,
  SavedRoutine,
  ThemeMode,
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
  const [data, setData] = useState<EventResponseDTO>(initialData);
  const [lang, setLang] = useState<Lang>('en');
  const [theme, setTheme] = useState<ThemeMode>('dark');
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

  const t = useMemo(() => createTranslator(lang), [lang]);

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

  // Initialize profile, credentials, ?host= token capture, and initial personalized fetch
  useEffect(() => {
    const profile = loadStoredProfile();
    if (profile.lang === 'zh' || profile.lang === 'en') {
      setLang(profile.lang);
      document.documentElement.lang = profile.lang === 'zh' ? 'zh-Hant' : 'en';
    }
    if (profile.theme === 'light' || profile.theme === 'dark') {
      setTheme(profile.theme);
      document.documentElement.classList.toggle('light', profile.theme === 'light');
    }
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

  // Top-level Handlers
  const toggleLang = () => {
    const next: Lang = lang === 'en' ? 'zh' : 'en';
    setLang(next);
    document.documentElement.lang = next === 'zh' ? 'zh-Hant' : 'en';
    saveStoredProfile({ lang: next });
  };

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.classList.toggle('light', next === 'light');
    saveStoredProfile({ theme: next });
  };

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
      saveStoredProfile({ name, color, lang, theme });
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
    <div className="space-y-3 min-w-0">
      <ConsensusStrip
        event={data.event}
        consensus={consensus}
        isHost={data.viewer.isHost}
        lang={lang}
        previewMatchId={previewMatchId}
        t={t}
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
        lang={lang}
        isDragging={isDragging}
        t={t}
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
      lang={lang}
      spotlightId={spotlightId}
      previewMatch={previewMatch}
      localRequiredOverrides={localRequiredOverrides}
      t={t}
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
      lang={lang}
      savedRoutines={savedRoutines}
      t={t}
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
    <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-3 sm:py-4 space-y-3">
      {!activeUser && (
        <div
          className="rounded-lg border border-[var(--primary)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{ background: 'color-mix(in srgb, var(--primary) 10%, var(--card))' }}
        >
          <span className="text-[var(--foreground)]">{t('joinBannerGuest')}</span>
          <button
            type="button"
            onClick={() => setShowJoinModal(true)}
            className="px-3 py-1 rounded-md bg-[var(--primary)] text-[var(--primary-foreground)] font-medium cursor-pointer"
          >
            {t('joinBannerBtn')}
          </button>
        </div>
      )}

      <TopBar
        event={data.event}
        isHost={data.viewer.isHost}
        lang={lang}
        theme={theme}
        t={t}
        onToggleLang={toggleLang}
        onToggleTheme={toggleTheme}
        onShareLink={handleShareLink}
        onOpenEdit={() => setShowEditModal(true)}
      />

      {/* Mobile 3-tab navigation (< lg) */}
      <div className="grid lg:hidden grid-cols-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-0.5 text-xs">
        <button
          type="button"
          onClick={() => setMobileTab('calendar')}
          className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mobileTab === 'calendar'
              ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
              : 'text-[var(--muted-foreground)] tab-soft-blue'
          }`}
        >
          {t('mobileTabCalendar')}
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('participants')}
          className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mobileTab === 'participants'
              ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
              : 'text-[var(--muted-foreground)] tab-soft-blue'
          }`}
        >
          {t('tabParticipants', { n: data.participants.length })}
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('mySchedule')}
          className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mobileTab === 'mySchedule'
              ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
              : 'text-[var(--muted-foreground)] tab-soft-blue'
          }`}
        >
          {t('tabMySchedule')}
          {activeUser?.status === 'pending' && (
            <span className="ml-1 inline-block w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--warning)' }} />
          )}
        </button>
      </div>

      {/* Desktop 2-column layout (lg+) */}
      <main className="hidden lg:grid lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] gap-3 items-start">
        <section>{calendarSection}</section>
        <aside className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-3.5 flex flex-col space-y-3 h-fit">
          <div className="grid grid-cols-2 rounded-lg border border-[var(--border)] bg-[var(--content)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setRightTab('participants')}
              className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                rightTab === 'participants'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--muted-foreground)] tab-soft-blue'
              }`}
            >
              {t('tabParticipants', { n: data.participants.length })}
            </button>
            <button
              type="button"
              onClick={() => setRightTab('mySchedule')}
              className={`py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                rightTab === 'mySchedule'
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'text-[var(--muted-foreground)] tab-soft-blue'
              }`}
            >
              {t('tabMySchedule')}
              {activeUser?.status === 'pending' && (
                <span className="ml-1 inline-block w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--warning)' }} />
              )}
            </button>
          </div>
          {rightTab === 'participants' ? participantsPanel : mySchedulePanel}
        </aside>
      </main>

      {/* Mobile active tab content (< lg) */}
      <main className="lg:hidden">
        {mobileTab === 'calendar' && calendarSection}
        {mobileTab === 'participants' && (
          <div className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-3">{participantsPanel}</div>
        )}
        {mobileTab === 'mySchedule' && (
          <div className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-3">{mySchedulePanel}</div>
        )}
      </main>

      {showJoinModal && (
        <JoinModal
          participants={data.participants}
          t={t}
          onClose={() => setShowJoinModal(false)}
          onJoin={handleJoinGuest}
          onRejoin={handleRejoin}
        />
      )}

      {showEditModal && data.viewer.isHost && (
        <EditEventModal
          event={data.event}
          hostToken={creds.hostToken || null}
          lang={lang}
          t={t}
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
          lang={lang}
          t={t}
          onClose={() => setConfirmSliceCandidate(null)}
          onPickKeys={executeConfirmKeys}
        />
      )}

      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
          {toasts.map((item) => {
            const borderColor =
              item.tone === 'success'
                ? 'var(--success)'
                : item.tone === 'warning'
                ? 'var(--warning)'
                : 'var(--primary)';
            return (
              <div
                key={item.id}
                className="pointer-events-auto px-3.5 py-2 rounded-lg bg-[var(--card)] border text-xs text-[var(--foreground)] flex items-center gap-2"
                style={{ borderColor }}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: borderColor }} />
                <span>{item.msg}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
