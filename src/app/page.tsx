'use client';

import {
  ArrowRight,
  CalendarDays,
  Clock,
  Plus,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import {
  Badge,
  Button,
  Card,
  PageHeader,
  Panel,
  Skeleton,
  cx,
} from '@/components/ui';
import { formatDateSpan } from '@/lib/dates';
import { loadRecentEvents } from '@/lib/localProfile';
import type { EventStatus, RecentEvent } from '@/lib/types';

type EventFilter = 'all' | EventStatus;

const RECENT_STORAGE_KEY = 'syncslot_recent_events_v1';

function persistRecentEvents(items: RecentEvent[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export default function EventsDashboardPage() {
  const { lang, t } = useAppPreferences();
  const [events, setEvents] = useState<RecentEvent[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [filter, setFilter] = useState<EventFilter>('all');

  useEffect(() => {
    setEvents(loadRecentEvents());
    setHydrated(true);
  }, []);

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

  const handleRemove = (id: string) => {
    const next = events.filter((ev) => ev.id !== id);
    setEvents(next);
    persistRecentEvents(next);
  };

  const handleClearAll = () => {
    setEvents([]);
    persistRecentEvents([]);
  };

  const formatVisited = (ts: number) => {
    try {
      return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-Hant' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ts));
    } catch {
      return '';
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
        subtitle={t('dashboardSubtitle')}
        action={
          <Link
            href="/new"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-800 active:bg-brand-900 dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('newEventCta')}</span>
          </Link>
        }
      />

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

        {hydrated && events.length > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClearAll}
            className="text-slate-600 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{lang === 'zh' ? '清除最近紀錄' : 'Clear recent'}</span>
          </Button>
        ) : null}
      </div>

      {!hydrated ? (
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
                {t('recentEventsTitle')}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {t('noEventsYet')}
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

            return (
              <Card
                key={ev.id}
                as="article"
                className="flex flex-col justify-between gap-4 transition-colors hover:border-brand-600/50 dark:hover:border-teal-600/50"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      href={`/e/${ev.id}`}
                      className="min-w-0 flex-1 text-base font-semibold text-slate-900 hover:text-brand-700 dark:text-slate-100 dark:hover:text-teal-300 transition-colors line-clamp-1"
                    >
                      {ev.title}
                    </Link>
                    <Badge tone={isConfirmed ? 'success' : 'brand'}>
                      {isConfirmed ? t('statusConfirmed') : t('statusPolling')}
                    </Badge>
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
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-[#242e3d]">
                  <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {t('lastVisitedLabel')}: {formatVisited(ev.visitedAt)}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRemove(ev.id)}
                      aria-label={
                        lang === 'zh'
                          ? `從最近紀錄移除 ${ev.title}`
                          : `Remove ${ev.title} from recent`
                      }
                      title={lang === 'zh' ? '移除' : 'Remove'}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <Link
                      href={`/e/${ev.id}`}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-brand-600 hover:bg-brand-50 hover:text-brand-800 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-teal-950/60 dark:hover:text-teal-200 transition-colors"
                    >
                      <span>{t('openEventBtn')}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
