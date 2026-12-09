'use client';

import { CalendarDays, Clock, Hash, Lock, Plus, Send, Server } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { DatePicker, DateTimePicker } from './DatePicker';
import { SignInGate } from '@/components/SignInGate';
import { UserAvatar } from '@/components/UserAvatar';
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
import { PRESET_COLORS } from '@/lib/colors';
import { validateEventDatesAndDuration } from '@/lib/consensus';
import { addDays, diffDays, formatMinutes, getTodayDateStr } from '@/lib/dates';
import type { DiscordGuildChannels, DiscordGuildsResponse } from '@/lib/discordFormat';
import type { DurationMode, EventMode } from '@/lib/types';

const INPUT_CLASS =
  'min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-500';

const LABEL_CLASS =
  'block text-xs font-semibold text-slate-700 dark:text-slate-300';

export function CreateEventForm() {
  const router = useRouter();
  const { lang, t } = useAppPreferences();
  const { user, guilds, loading: authLoading } = useAuth();

  const today = getTodayDateStr();
  const [mode, setMode] = useState<EventMode>('timeSlot');
  const [title, setTitle] = useState('');
  const hostColor = user?.defaultColor || PRESET_COLORS[0];
  const [discordGuildId, setDiscordGuildId] = useState('');
  const [restrictToGuild, setRestrictToGuild] = useState(false);
  const [discordChannelId, setDiscordChannelId] = useState('');
  const [announceOnCreate, setAnnounceOnCreate] = useState(true);
  const [botConfigured, setBotConfigured] = useState<boolean | null>(null);
  const [botGuilds, setBotGuilds] = useState<DiscordGuildChannels[]>([]);
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [searchStart, setSearchStart] = useState(() => addDays(today, 3));
  const [searchEnd, setSearchEnd] = useState(() => addDays(today, 9));
  const [dayStartMin, setDayStartMin] = useState(540);
  const [dayEndMin, setDayEndMin] = useState(1320);
  const [durationMode, setDurationMode] = useState<DurationMode>('fixed');
  const [durationValue, setDurationValue] = useState(4);
  const [deadline, setDeadline] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawDate = new URLSearchParams(window.location.search).get('date');
    if (rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      setSearchStart(rawDate);
      setSearchEnd(addDays(rawDate, 6));
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setBotConfigured(null);
      setBotGuilds([]);
      return;
    }
    let cancelled = false;
    fetch('/api/discord/guilds', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<DiscordGuildsResponse>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        setBotConfigured(Boolean(data.botConfigured));
        setBotGuilds(Array.isArray(data.guilds) ? data.guilds : []);
      })
      .catch(() => {
        if (!cancelled) setBotConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const maxDays = Math.max(1, diffDays(searchStart, searchEnd) + 1);
  const maxHalfHours = Math.floor((dayEndMin - dayStartMin) / 30);

  const handleModeChange = (nextMode: EventMode) => {
    setMode(nextMode);
    setErrorMsg('');
    if (nextMode === 'dateOnly') {
      setSearchEnd(addDays(searchStart, 20));
      setDurationMode('fixed');
      setDurationValue(3);
    } else {
      setSearchEnd(addDays(searchStart, 6));
      setDurationValue(4);
      if (maxHalfHours < 1) {
        setDurationMode('flexible');
      }
    }
  };

  const handleSearchStartChange = (val: string) => {
    setSearchStart(val);
    if (val && searchEnd < val) {
      setSearchEnd(val);
    }
    if (val && deadline && deadline.slice(0, 10) > val) {
      setDeadline(`${val}T23:59`);
    }
    if (mode === 'dateOnly' && val && searchEnd >= val) {
      const span = Math.max(1, diffDays(val, searchEnd) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const handleSearchEndChange = (val: string) => {
    setSearchEnd(val);
    if (mode === 'dateOnly' && searchStart && val >= searchStart) {
      const span = Math.max(1, diffDays(searchStart, val) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const handleDayStartChange = (nextStart: number) => {
    setDayStartMin(nextStart);
    if (dayEndMin <= nextStart) {
      const nextEnd = Math.min(1440, nextStart + 60);
      setDayEndMin(nextEnd);
      const nextMaxHalfHours = Math.floor((nextEnd - nextStart) / 30);
      if (nextMaxHalfHours < 1) {
        setDurationMode('flexible');
      } else if (durationValue > nextMaxHalfHours) {
        setDurationValue(nextMaxHalfHours);
      }
    } else {
      const nextMaxHalfHours = Math.floor((dayEndMin - nextStart) / 30);
      if (nextMaxHalfHours < 1) {
        setDurationMode('flexible');
      } else if (durationValue > nextMaxHalfHours) {
        setDurationValue(nextMaxHalfHours);
      }
    }
  };

  const handleDayEndChange = (nextEnd: number) => {
    setDayEndMin(nextEnd);
    if (nextEnd > dayStartMin) {
      const nextMaxHalfHours = Math.floor((nextEnd - dayStartMin) / 30);
      if (nextMaxHalfHours < 1) {
        setDurationMode('flexible');
      } else if (durationValue > nextMaxHalfHours) {
        setDurationValue(nextMaxHalfHours);
      }
    }
  };

  const selectedGuild = guilds.find((g) => g.id === discordGuildId) || null;
  const selectedBotGuild = botGuilds.find((g) => g.id === discordGuildId) || null;
  const availableTextChannels = selectedBotGuild?.textChannels || [];
  const hostDisplayName = user?.globalName || user?.username || '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg('');

    const effectiveDurationValue =
      durationMode === 'fixed'
        ? mode === 'dateOnly'
          ? Math.min(durationValue, maxDays)
          : Math.min(durationValue, Math.max(1, maxHalfHours))
        : durationValue;

    const validation = validateEventDatesAndDuration({
      mode,
      searchStart,
      searchEnd,
      dayStartMin,
      dayEndMin,
      durationMode,
      durationValue: effectiveDurationValue,
      deadline: deadline || null,
    });

    if (!validation.ok) {
      if (validation.code === 'INVALID_DATE_RANGE') setErrorMsg(t('toastSearchEndInvalid'));
      else if (validation.code === 'DATE_SPAN_TOO_LONG')
        setErrorMsg(t('toastDateSpanTooLong', { max: validation.maxDays || 60 }));
      else if (validation.code === 'INVALID_DEADLINE') setErrorMsg(t('toastDeadlineInvalid'));
      else if (validation.code === 'INVALID_DAILY_WINDOW') setErrorMsg(t('toastDailyEndInvalid'));
      else if (validation.code === 'DURATION_EXCEEDS_RANGE')
        setErrorMsg(t('toastDurationExceedsRange', { max: validation.maxDays || maxDays }));
      else if (validation.code === 'SLOT_DURATION_EXCEEDS_RANGE')
        setErrorMsg(t('toastSlotDurationExceedsRange'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title,
          hostName: hostDisplayName,
          mode,
          searchStart,
          searchEnd,
          dayStartMin,
          dayEndMin,
          durationMode,
          durationValue: effectiveDurationValue,
          location,
          description,
          deadline: deadline || null,
          discordGuildId: selectedGuild ? selectedGuild.id : null,
          discordGuildName: selectedGuild ? selectedGuild.name : null,
          restrictToGuild: selectedGuild ? restrictToGuild : false,
          discordChannelId: selectedGuild && discordChannelId ? discordChannelId : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || t('toastActionFailed'));
        setSubmitting(false);
        return;
      }

      if (botConfigured && selectedGuild && discordChannelId && announceOnCreate) {
        await fetch(`/api/events/${data.eventId}/discord/announce`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ channelId: discordChannelId }),
        }).catch(() => null);
      }

      router.push(`/e/${data.eventId}`);
    } catch {
      setErrorMsg(t('toastActionFailed'));
      setSubmitting(false);
    }
  };

  const timeOptions = (start: number, end: number, step = 15) => {
    const out: number[] = [];
    for (let m = start; m <= end; m += step) out.push(m);
    return out;
  };

  if (authLoading) {
    return (
      <div>
        <PageHeader
          back={{ href: '/', label: t('backToEvents') }}
          title={t('createEventTitle')}
          subtitle={t('createEventDesc')}
        />
        <Panel bodyClassName="space-y-4">
          <Skeleton className="h-10 w-1/2" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-12 w-full" />
        </Panel>
      </div>
    );
  }

  if (!user) {
    return (
      <div>
        <PageHeader
          back={{ href: '/', label: t('backToEvents') }}
          title={t('createEventTitle')}
          subtitle={t('createEventDesc')}
        />
        <SignInGate nextPath="/new" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        back={{ href: '/', label: t('backToEvents') }}
        title={t('createEventTitle')}
        subtitle={t('createEventDesc')}
      />

      <form onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <Panel
            className="lg:col-span-7"
            bodyClassName="space-y-5"
            title={lang === 'zh' ? '活動基本資訊' : 'Event Details'}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleModeChange('timeSlot')}
                aria-pressed={mode === 'timeSlot'}
                className={cx(
                  'rounded-xl border p-3.5 text-left transition-colors cursor-pointer',
                  mode === 'timeSlot'
                    ? 'border-brand-700 bg-brand-50/80 ring-1 ring-brand-700 dark:border-teal-500 dark:bg-teal-950/50 dark:ring-teal-500'
                    : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/80 dark:border-[#242e3d] dark:bg-[#131922] dark:hover:border-[#2c384a] dark:hover:bg-[#1a222e]'
                )}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Clock
                    className={cx(
                      'h-4 w-4 shrink-0',
                      mode === 'timeSlot'
                        ? 'text-brand-700 dark:text-teal-400'
                        : 'text-slate-500 dark:text-slate-400'
                    )}
                    aria-hidden="true"
                  />
                  <span>{t('modeTimeSlot')}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {t('modeTimeSlotDesc')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange('dateOnly')}
                aria-pressed={mode === 'dateOnly'}
                className={cx(
                  'rounded-xl border p-3.5 text-left transition-colors cursor-pointer',
                  mode === 'dateOnly'
                    ? 'border-brand-700 bg-brand-50/80 ring-1 ring-brand-700 dark:border-teal-500 dark:bg-teal-950/50 dark:ring-teal-500'
                    : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/80 dark:border-[#242e3d] dark:bg-[#131922] dark:hover:border-[#2c384a] dark:hover:bg-[#1a222e]'
                )}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <CalendarDays
                    className={cx(
                      'h-4 w-4 shrink-0',
                      mode === 'dateOnly'
                        ? 'text-brand-700 dark:text-teal-400'
                        : 'text-slate-500 dark:text-slate-400'
                    )}
                    aria-hidden="true"
                  />
                  <span>{t('modeDateOnly')}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {t('modeDateOnlyDesc')}
                </p>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className={LABEL_CLASS}>{t('eventNameLabel')}</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('eventNamePlaceholder')}
                  className={INPUT_CLASS}
                />
              </label>

              <div className="space-y-1.5">
                <span className={LABEL_CLASS}>{t('hostNameLabel')}</span>
                <Card
                  padding="none"
                  className="flex min-h-[42px] items-center justify-between gap-2.5 bg-slate-50/80 px-3 py-1.5 dark:bg-[#131922]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar
                      avatarUrl={user.avatarUrl}
                      name={hostDisplayName}
                      color={hostColor}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {hostDisplayName}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        @{user.username}
                      </div>
                    </div>
                  </div>
                  <Badge tone="brand">{t('hostTag')}</Badge>
                </Card>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/15 dark:border-white/20 shrink-0"
                      style={{ backgroundColor: hostColor }}
                    />
                    <span>{t('accountColorLabel')}</span>
                  </span>
                  <Link
                    href="/account"
                    className="font-medium text-brand-700 hover:underline dark:text-teal-400"
                  >
                    {t('changeColorInAccount')}
                  </Link>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-[#242e3d] dark:bg-[#131922]">
              <label className="block space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <Server className="h-3.5 w-3.5 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                  <span>{t('discordGuildLabel')}</span>
                </span>
                <select
                  value={discordGuildId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setDiscordGuildId(nextId);
                    setDiscordChannelId('');
                    if (!nextId) setRestrictToGuild(false);
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">{t('discordGuildNone')}</option>
                  {guilds.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>

              {selectedGuild ? (
                <div className="space-y-2.5">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={restrictToGuild}
                      onChange={(e) => setRestrictToGuild(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
                    />
                    <div className="space-y-0.5">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                        <Lock className="h-3 w-3 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                        <span>{t('restrictToGuildLabel')}</span>
                      </span>
                      <p className="text-slate-500 dark:text-slate-400">
                        {t('restrictToGuildHint')}
                      </p>
                    </div>
                  </label>

                  {botConfigured === true && selectedBotGuild ? (
                    <div className="space-y-2 pt-1 border-t border-slate-200/80 dark:border-[#242e3d]">
                      <label className="block space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                          <Hash className="h-3.5 w-3.5 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                          <span>{t('discordChannelLabel')}</span>
                        </span>
                        <select
                          value={discordChannelId}
                          onChange={(e) => setDiscordChannelId(e.target.value)}
                          className={INPUT_CLASS}
                        >
                          <option value="">{t('discordChannelNone')}</option>
                          {availableTextChannels.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              #{ch.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      {discordChannelId ? (
                        <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={announceOnCreate}
                            onChange={(e) => setAnnounceOnCreate(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
                          />
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100">
                              <Send className="h-3 w-3 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                              <span>{t('announceOnCreateLabel')}</span>
                            </span>
                            <p className="text-slate-500 dark:text-slate-400">
                              {t('announceOnCreateHint')}
                            </p>
                          </div>
                        </label>
                      ) : null}
                    </div>
                  ) : botConfigured === true && !selectedBotGuild ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/80 dark:border-[#242e3d]">
                      {t('discordBotNotInGuildNote')}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {botConfigured === false ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('discordBotNotConfiguredNote')}
                </p>
              ) : null}
            </div>

            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>{t('locationFieldLabel')}</span>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t('locationPlaceholder')}
                className={INPUT_CLASS}
              />
            </label>

            <label className="block space-y-1.5">
              <span className={LABEL_CLASS}>{t('descriptionFieldLabel')}</span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('descriptionPlaceholder')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-500"
              />
            </label>
          </Panel>

          <Panel
            className="lg:col-span-5"
            bodyClassName="space-y-4"
            title={lang === 'zh' ? '日期範圍與時間設定' : 'Schedule Window'}
            action={<Badge tone="neutral">{t('hktTimezoneBadge')}</Badge>}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className={LABEL_CLASS}>{t('searchStartLabel')}</span>
                <DatePicker
                  value={searchStart}
                  onChange={handleSearchStartChange}
                  lang={lang}
                  ariaLabel={t('searchStartLabel')}
                />
              </div>

              <div className="space-y-1.5">
                <span className={LABEL_CLASS}>{t('searchEndLabel')}</span>
                <DatePicker
                  value={searchEnd}
                  min={searchStart}
                  onChange={handleSearchEndChange}
                  lang={lang}
                  ariaLabel={t('searchEndLabel')}
                />
              </div>
            </div>

            {mode === 'timeSlot' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className={LABEL_CLASS}>{t('dailyStartLabel')}</span>
                  <select
                    value={dayStartMin}
                    onChange={(e) => handleDayStartChange(Number(e.target.value))}
                    className={INPUT_CLASS}
                  >
                    {timeOptions(0, 1425, 15).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes(m)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className={LABEL_CLASS}>{t('dailyEndLabel')}</span>
                  <select
                    value={dayEndMin}
                    onChange={(e) => handleDayEndChange(Number(e.target.value))}
                    className={INPUT_CLASS}
                  >
                    {timeOptions(15, 1440, 15).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes(m)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className={LABEL_CLASS}>{t('durationModeLabel')}</span>
                <select
                  value={durationMode}
                  onChange={(e) =>
                    setDurationMode(e.target.value === 'flexible' ? 'flexible' : 'fixed')
                  }
                  className={INPUT_CLASS}
                >
                  <option value="fixed" disabled={mode === 'timeSlot' && maxHalfHours < 1}>
                    {t('targetDurationOption')}
                  </option>
                  <option value="flexible">{t('flexibleOption')}</option>
                </select>
              </label>

              {durationMode === 'fixed' && (mode === 'dateOnly' || maxHalfHours >= 1) && (
                <label className="block space-y-1.5">
                  <span className={LABEL_CLASS}>
                    {mode === 'dateOnly' ? t('targetDaysLabel') : t('targetDurationLabel')}{' '}
                    {mode === 'dateOnly' && (
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        {t('maxDaysHint', { n: maxDays })}
                      </span>
                    )}
                  </span>
                  {mode === 'dateOnly' ? (
                    <input
                      type="number"
                      min={1}
                      max={maxDays}
                      value={Math.min(durationValue, maxDays)}
                      onChange={(e) =>
                        setDurationValue(Math.max(1, Math.min(maxDays, Number(e.target.value) || 1)))
                      }
                      className={INPUT_CLASS}
                    />
                  ) : (
                    <select
                      value={Math.min(durationValue, maxHalfHours)}
                      onChange={(e) => setDurationValue(Number(e.target.value))}
                      className={INPUT_CLASS}
                    >
                      {[1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48]
                        .filter((s) => s <= maxHalfHours)
                        .map((slots) => (
                          <option key={slots} value={slots}>
                            {t('hoursOption', {
                              n: (slots * 0.5).toFixed(1).replace(/\.0$/, ''),
                            })}
                          </option>
                        ))}
                    </select>
                  )}
                </label>
              )}
            </div>

            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>{t('deadlineFieldLabel')}</span>
              <DateTimePicker
                value={deadline}
                max={`${searchStart}T23:59`}
                onChange={setDeadline}
                lang={lang}
                ariaLabel={t('deadlineFieldLabel')}
              />
            </div>

            {errorMsg ? <Alert kind="error">{errorMsg}</Alert> : null}

            <div className="pt-1">
              <Button type="submit" variant="primary" block busy={submitting}>
                {!submitting && <Plus className="h-4 w-4" aria-hidden="true" />}
                <span>{submitting ? t('creatingEventBtn') : t('createEventBtn')}</span>
              </Button>
            </div>
          </Panel>
        </div>
      </form>
    </div>
  );
}
