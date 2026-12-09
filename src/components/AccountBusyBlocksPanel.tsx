'use client';

import { CalendarOff, CheckCircle2, ExternalLink, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { DatePicker } from '@/components/DatePicker';
import { Alert, Badge, Button, Card, Panel, Skeleton } from '@/components/ui';
import { formatDateSpan, formatMinutes, getTodayDateStr } from '@/lib/dates';
import type { UserBusyBlockDTO } from '@/lib/types';

const INPUT_CLASS =
  'min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-500';

const TIME_STEPS: number[] = Array.from({ length: 97 }, (_, i) => i * 15);

export function AccountBusyBlocksPanel({
  refreshKey = 0,
  onChanged,
}: {
  refreshKey?: number;
  onChanged?: () => void;
} = {}) {
  const { lang, t } = useAppPreferences();
  const { user } = useAuth();
  const today = getTodayDateStr();

  const [blocks, setBlocks] = useState<UserBusyBlockDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const [dateStart, setDateStart] = useState(today);
  const [dateEnd, setDateEnd] = useState(today);
  const [allDay, setAllDay] = useState(true);
  const [startMin, setStartMin] = useState(540);
  const [endMin, setEndMin] = useState(1080);
  const [label, setLabel] = useState('');
  const [keepPrivate, setKeepPrivate] = useState(true);

  const fetchBlocks = useCallback(async () => {
    if (!user) {
      setBlocks([]);
      return;
    }
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch('/api/me/busy-blocks', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        setLoadError(true);
        return;
      }
      const data = (await res.json()) as { busyBlocks?: UserBusyBlockDTO[] };
      setBlocks(Array.isArray(data.busyBlocks) ? data.busyBlocks : []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchBlocks();
  }, [fetchBlocks, refreshKey]);

  if (!user) return null;

  const handleStartChange = (val: string) => {
    setDateStart(val);
    if (val && dateEnd < val) {
      setDateEnd(val);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSavedNotice(false);

    if (!dateStart) {
      setFormError(t('toastActionFailed'));
      return;
    }
    const effectiveEnd = dateEnd >= dateStart ? dateEnd : dateStart;
    if (!allDay && endMin <= startMin) {
      setFormError(t('toastEndAfterStart'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/me/busy-blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          dateStart,
          dateEnd: effectiveEnd,
          startMin: allDay ? null : startMin,
          endMin: allDay ? null : endMin,
          label: label.trim(),
          isPublicLabel: !keepPrivate,
        }),
      });
      if (!res.ok) {
        setFormError(t('toastActionFailed'));
        return;
      }
      const data = (await res.json()) as { busyBlocks?: UserBusyBlockDTO[] };
      if (Array.isArray(data.busyBlocks)) {
        setBlocks(data.busyBlocks);
      } else {
        await fetchBlocks();
      }
      setLabel('');
      setSavedNotice(true);
      onChanged?.();
      window.setTimeout(() => setSavedNotice(false), 2400);
    } catch {
      setFormError(t('toastActionFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/me/busy-blocks?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as { busyBlocks?: UserBusyBlockDTO[] };
        if (Array.isArray(data.busyBlocks)) {
          setBlocks(data.busyBlocks);
        } else {
          setBlocks((prev) => prev.filter((b) => b.id !== id));
        }
        onChanged?.();
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section id="busy-dates" className="space-y-4 scroll-mt-20">
      <Panel
        title={t('specificBusyTitle')}
        subtitle={t('specificBusyDesc')}
        action={
          <div className="flex items-center gap-2">
            {savedNotice ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span>{t('savedSyncedStatus')}</span>
              </Badge>
            ) : null}
            {!loading ? <Badge tone="brand">{blocks.length}</Badge> : null}
          </div>
        }
        bodyClassName="space-y-5"
      >
        {loadError ? (
          <Alert
            kind="error"
            action={
              <Button variant="secondary" size="sm" onClick={fetchBlocks}>
                {t('retryBtn')}
              </Button>
            }
          >
            {t('toastActionFailed')}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <form
            onSubmit={handleAdd}
            className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4 dark:border-[#242e3d] dark:bg-[#131922]"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('addBusyBlockBtn')}
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('busyDateStartLabel')}
                </span>
                <DatePicker
                  value={dateStart}
                  onChange={handleStartChange}
                  lang={lang}
                  ariaLabel={t('busyDateStartLabel')}
                />
              </div>
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('busyDateEndLabel')}
                </span>
                <DatePicker
                  value={dateEnd}
                  min={dateStart}
                  onChange={setDateEnd}
                  lang={lang}
                  ariaLabel={t('busyDateEndLabel')}
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
                className="h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
              />
              <span className="font-medium">{t('allDayToggleLabel')}</span>
            </label>

            {!allDay ? (
              <div className="grid grid-cols-2 gap-3">
                <select
                  aria-label={t('dailyStartLabel')}
                  value={startMin}
                  onChange={(e) => setStartMin(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  {TIME_STEPS.slice(0, -1).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t('dailyEndLabel')}
                  value={endMin}
                  onChange={(e) => setEndMin(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  {TIME_STEPS.slice(1).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('busyReasonPlaceholder')}
              className={INPUT_CLASS}
            />

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={keepPrivate}
                onChange={(e) => setKeepPrivate(e.target.checked)}
                className="h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
              />
              <span>{t('keepLabelPrivate')}</span>
            </label>

            {formError ? <Alert kind="error">{formError}</Alert> : null}

            <Button type="submit" variant="primary" block busy={submitting}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('addBusyBlockBtn')}</span>
            </Button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {loading ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : blocks.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-8 text-center dark:border-[#242e3d]">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-teal-950/60 dark:text-teal-300">
                  <CalendarOff className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="max-w-sm text-sm text-slate-600 dark:text-slate-400">
                  {t('noSpecificBusyBlocks')}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {blocks.map((block) => {
                  const dateLabel = formatDateSpan(block.dateStart, block.dateEnd, lang, true);
                  const timeLabel =
                    block.startMin !== null && block.endMin !== null
                      ? `${formatMinutes(block.startMin)} – ${formatMinutes(block.endMin)}`
                      : t('allDayBusyTag');
                  const isConfirmedEvent = block.source === 'confirmedEvent';
                  const isSyncedFromEvent = !isConfirmedEvent && block.id.startsWith('evsync:');
                  return (
                    <Card
                      key={block.id}
                      padding="sm"
                      className="flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#131922]"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {dateLabel}
                          </span>
                          <Badge tone="neutral">{timeLabel}</Badge>
                          {isConfirmedEvent ? (
                            <Badge tone="brand">{t('confirmedEventBadge')}</Badge>
                          ) : isSyncedFromEvent ? (
                            <Badge tone="neutral">{t('syncedFromEventBadge')}</Badge>
                          ) : (
                            <Badge tone={block.isPublicLabel ? 'success' : 'warning'}>
                              {block.isPublicLabel ? (
                                <Eye className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <EyeOff className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>
                                {block.isPublicLabel ? t('publicTag') : t('privateTag')}
                              </span>
                            </Badge>
                          )}
                        </div>
                        {block.label ? (
                          <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                            {block.label}
                          </p>
                        ) : null}
                      </div>

                      {isConfirmedEvent && block.eventId ? (
                        <Link
                          href={`/e/${block.eventId}`}
                          className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-brand-600/40 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 dark:border-teal-600/50 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-950 transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t('viewEventLink')}</span>
                        </Link>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          busy={deletingId === block.id}
                          onClick={() => handleDelete(block.id)}
                          aria-label={t('deleteBtn')}
                          className="shrink-0 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">{t('deleteBtn')}</span>
                        </Button>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Panel>
    </section>
  );
}
