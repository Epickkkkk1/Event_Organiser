'use client';

import {
  ArrowRight,
  CalendarDays,
  Clock,
  Lock,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { CommunityCalendar } from '@/components/CommunityCalendar';
import { SignInGate } from '@/components/SignInGate';
import {
  Alert,
  Badge,
  Button,
  Card,
  PageHeader,
  Panel,
  Skeleton,
  cx,
} from '@/components/ui';
import { formatDateSpan } from '@/lib/dates';
import type { EventDTO, EventStatus } from '@/lib/types';

type EventFilter = 'all' | EventStatus;
type EventRole = 'host' | 'joined' | 'guild';

interface DashboardEvent extends EventDTO {
  role: EventRole;
  participantCount?: number;
  respondedCount?: number;
}

const ROLE_BADGE_TONE: Record<EventRole, 'brand' | 'success' | 'neutral'> = {
  host: 'brand',
  joined: 'success',
  guild: 'neutral',
};

export default function EventsDashboardPage() {
  const { lang, t } = useAppPreferences();
  const { user, loading: authLoading } = useAuth();
  const [events, setEvents] = useState<DashboardEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [filter, setFilter] = useState<EventFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState(false);
  const [calendarRefreshKey, setCalendarRefreshKey] = useState(0);

  const fetchEvents = useCallback(async () => {
    if (!user) {
      setEvents([]);
      return;
    }
    setLoadingEvents(true);
    setFetchError(false);
    try {
      const res = await fetch('/api/events', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        setFetchError(true);
        return;
      }
      const data = (await res.json()) as { events?: DashboardEvent[] };
      setEvents(Array.isArray(data.events) ? data.events : []);
    } catch {
      setFetchError(true);
    } finally {
      setLoadingEvents(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading && user) {
      fetchEvents();
    } else if (!authLoading && !user) {
      setEvents([]);
    }
  }, [authLoading, user, fetchEvents]);

  const counts = useMemo(() => {
    let polling = 0;
    let confirmed = 0;
    for (const ev of events) {
      if (ev.status === 'confirmed') confirmed += 1;
      else polling += 1;
    }
    return { all: events.length, polling, confirmed };
  }, [events]);

  const filteredEvents = useMemo(() => {
    if (filter === 'all') return events;
    return events.filter((ev) => ev.status === filter);
  }, [events, filter]);

  const roleLabel = (role: EventRole): string => {
    if (role === 'host') return t('roleHosting');
    if (role === 'joined') return t('roleJoined');
    return t('roleServer');
  };

  const handleDeleteEvent = async (eventId: string) => {
    setDeletingId(eventId);
    setDeleteError(false);
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        setDeleteError(true);
        return;
      }
      setEvents((prev) => prev.filter((item) => item.id !== eventId));
      setConfirmDeleteId(null);
      setCalendarRefreshKey((k) => k + 1);
    } catch {
      setDeleteError(true);
    } finally {
      setDeletingId(null);
    }
  };

  const tabs: Array<{ id: EventFilter; label: string; count: number }> = [
    { id: 'all', label: t('filterAll'), count: counts.all },
    { id: 'polling', label: t('filterPolling'), count: counts.polling },
    { id: 'confirmed', label: t('filterConfirmed'), count: counts.confirmed },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('dashboardTitle')}
        subtitle={t('dashboardSubtitleAuth')}
        action={
          user ? (
            <Link
              href="/new"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-800 active:bg-brand-900 dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('newEventCta')}</span>
            </Link>
          ) : undefined
        }
      />

      {authLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card className="space-y-3">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-8 w-24" />
          </Card>
          <Card className="space-y-3">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-8 w-24" />
          </Card>
        </div>
      ) : !user ? (
        <SignInGate />
      ) : (
        <>
          <CommunityCalendar refreshKey={calendarRefreshKey} />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label={t('dashboardTitle')}
              className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#242e3d] dark:bg-[#161d27]"
            >
              {tabs.map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={cx(
                      'inline-flex min-h-[36px] items-center gap-2 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#1d2634] dark:hover:text-white'
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cx(
                        'rounded-full px-1.5 py-0.5 text-[11px] leading-none font-semibold',
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-[#1d2634] dark:text-slate-300'
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                fetchEvents();
                setCalendarRefreshKey((k) => k + 1);
              }}
              disabled={loadingEvents}
            >
              <RefreshCw
                className={cx('h-3.5 w-3.5', loadingEvents && 'animate-spin')}
                aria-hidden="true"
              />
              <span>{lang === 'zh' ? '重新整理' : 'Refresh'}</span>
            </Button>
          </div>

          {deleteError ? (
            <Alert kind="error">{t('toastActionFailed')}</Alert>
          ) : null}

          {fetchError ? (
            <Alert
              kind="error"
              action={
                <Button variant="secondary" size="sm" onClick={fetchEvents}>
                  {t('retryBtn')}
                </Button>
              }
            >
              {t('toastActionFailed')}
            </Alert>
          ) : loadingEvents && events.length === 0 ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card className="space-y-3">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-8 w-24" />
              </Card>
              <Card className="space-y-3">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-8 w-24" />
              </Card>
            </div>
          ) : events.length === 0 ? (
            <Panel className="text-center" bodyClassName="py-10 sm:py-12">
              <div className="mx-auto flex max-w-md flex-col items-center space-y-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-teal-950/60 dark:text-teal-300">
                  <CalendarDays className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {t('dashboardTitle')}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {t('noEventsDashboard')}
                  </p>
                </div>
                <Link
                  href="/new"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('newEventCta')}</span>
                </Link>
              </div>
            </Panel>
          ) : filteredEvents.length === 0 ? (
            <Panel className="text-center" bodyClassName="py-10">
              <div className="mx-auto flex max-w-md flex-col items-center space-y-3">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {t('noFilteredEvents')}
                </p>
                <Button variant="secondary" size="sm" onClick={() => setFilter('all')}>
                  {t('clearFilterBtn')}
                </Button>
              </div>
            </Panel>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredEvents.map((ev) => {
                const isConfirmed = ev.status === 'confirmed';
                const ModeIcon = ev.mode === 'dateOnly' ? CalendarDays : Clock;
                const role: EventRole = ev.role || 'guild';

                return (
                  <Card
                    key={ev.id}
                    as="article"
                    className="flex flex-col justify-between gap-4 transition-colors hover:border-brand-600/50 dark:hover:border-teal-600/50"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/e/${ev.id}`}
                          className="min-w-0 flex-1 text-base font-semibold text-slate-900 hover:text-brand-700 dark:text-slate-100 dark:hover:text-teal-300 transition-colors line-clamp-1"
                        >
                          {ev.title}
                        </Link>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Badge tone={ROLE_BADGE_TONE[role]}>
                            {roleLabel(role)}
                          </Badge>
                          <Badge tone={isConfirmed ? 'success' : 'brand'}>
                            {isConfirmed ? t('statusConfirmed') : t('statusPolling')}
                          </Badge>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                        <Badge tone="neutral">
                          <ModeIcon className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {ev.mode === 'dateOnly'
                              ? t('modeDateOnlyShort')
                              : t('modeTimeSlotShort')}
                          </span>
                        </Badge>
                        <span>
                          {formatDateSpan(ev.searchStart, ev.searchEnd, lang, true)}
                        </span>
                        {ev.discordGuildName ? (
                          <Badge tone="neutral">
                            {ev.restrictToGuild ? (
                              <Lock className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Server className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span className="max-w-[140px] truncate">
                              {ev.discordGuildName}
                            </span>
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-[#242e3d]">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                          <span className="truncate">
                            {t('hostedBy')} {ev.hostName}
                          </span>
                          {typeof ev.participantCount === 'number' &&
                          typeof ev.respondedCount === 'number' ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 shrink-0">
                                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                {t('respondedProgress', {
                                  responded: ev.respondedCount,
                                  total: ev.participantCount,
                                })}
                              </span>
                            </>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {role === 'host' && confirmDeleteId !== ev.id ? (
                            <Button
                              variant="danger"
                              size="sm"
                              aria-label={`${t('deleteEventBtn')}: ${ev.title}`}
                              onClick={() => {
                                setDeleteError(false);
                                setConfirmDeleteId(ev.id);
                              }}
                              className="!min-h-[36px] !px-2.5"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}

                          <Link
                            href={`/e/${ev.id}`}
                            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-brand-600 hover:bg-brand-50 hover:text-brand-800 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-teal-950/60 dark:hover:text-teal-200 transition-colors"
                          >
                            <span>{t('openEventBtn')}</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>

                      {role === 'host' && confirmDeleteId === ev.id ? (
                        <div className="rounded-lg border border-red-200 bg-red-50/80 p-2.5 space-y-2 dark:border-red-900/60 dark:bg-red-950/30">
                          <p className="text-xs text-red-800 dark:text-red-200">
                            {t('deleteEventConfirmDesc')}
                          </p>
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={deletingId === ev.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="!min-h-[34px]"
                            >
                              {t('cancelBtn')}
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              busy={deletingId === ev.id}
                              onClick={() => handleDeleteEvent(ev.id)}
                              className="!min-h-[34px]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {deletingId === ev.id
                                  ? t('deletingEventBtn')
                                  : t('confirmDeleteBtn')}
                              </span>
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
