'use client';

import { Hash, Lock, Server, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { DatePicker, DateTimePicker } from '@/components/DatePicker';
import { Button, Card } from '@/components/ui';
import { validateEventDatesAndDuration } from '@/lib/consensus';
import { diffDays, formatMinutes } from '@/lib/dates';
import type { DiscordGuildChannels, DiscordGuildsResponse, EventWithDiscord } from '@/lib/discordFormat';
import type { DurationMode } from '@/lib/types';

interface EditEventModalProps {
  event: EventWithDiscord;
  onClose: () => void;
  onSave: (patch: {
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
    discordGuildId?: string | null;
    discordGuildName?: string | null;
    restrictToGuild?: boolean;
    discordChannelId?: string | null;
  }) => Promise<void>;
  onDelete?: () => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
}

const INPUT_CLASS =
  'w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500';

export function EditEventModal({
  event,
  onClose,
  onSave,
  onDelete,
  onToast,
}: EditEventModalProps) {
  const { lang, t } = useAppPreferences();
  const { guilds } = useAuth();
  const [title, setTitle] = useState(event.title);
  const [location, setLocation] = useState(event.location);
  const [description, setDescription] = useState(event.description);
  const [searchStart, setSearchStart] = useState(event.searchStart);
  const [searchEnd, setSearchEnd] = useState(event.searchEnd);
  const [dayStartMin, setDayStartMin] = useState(event.dayStartMin);
  const [dayEndMin, setDayEndMin] = useState(event.dayEndMin);
  const [durationMode, setDurationMode] = useState<DurationMode>(event.durationMode);
  const [durationValue, setDurationValue] = useState(event.durationValue);
  const [deadline, setDeadline] = useState(event.deadline || '');
  const [discordGuildId, setDiscordGuildId] = useState(event.discordGuildId || '');
  const [restrictToGuild, setRestrictToGuild] = useState(event.restrictToGuild);
  const [discordChannelId, setDiscordChannelId] = useState(event.discordChannelId || '');
  const [botConfigured, setBotConfigured] = useState<boolean | null>(null);
  const [botGuilds, setBotGuilds] = useState<DiscordGuildChannels[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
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
  }, []);

  const guildOptions =
    event.discordGuildId && !guilds.some((g) => g.id === event.discordGuildId)
      ? [
          {
            id: event.discordGuildId,
            name: event.discordGuildName || event.discordGuildId,
            icon: null,
            permissions: '0',
          },
          ...guilds,
        ]
      : guilds;

  const selectedGuild = guildOptions.find((g) => g.id === discordGuildId) || null;
  const selectedBotGuild = botGuilds.find((g) => g.id === discordGuildId) || null;
  const availableTextChannels = selectedBotGuild?.textChannels || [];

  const maxDays = Math.max(1, diffDays(searchStart, searchEnd) + 1);
  const maxHalfHours = Math.floor((dayEndMin - dayStartMin) / 30);

  const handleDayStartChange = (nextStart: number) => {
    setDayStartMin(nextStart);
    const nextEnd = dayEndMin <= nextStart ? Math.min(1440, nextStart + 60) : dayEndMin;
    if (nextEnd !== dayEndMin) setDayEndMin(nextEnd);
    const nextMaxHalfHours = Math.floor((nextEnd - nextStart) / 30);
    if (nextMaxHalfHours < 1) {
      setDurationMode('flexible');
    } else if (durationValue > nextMaxHalfHours) {
      setDurationValue(nextMaxHalfHours);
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

  const handleSearchStartChange = (val: string) => {
    setSearchStart(val);
    if (val && deadline && deadline.slice(0, 10) > val) {
      setDeadline(`${val}T23:59`);
    }
    if (event.mode === 'dateOnly' && val && searchEnd >= val) {
      const span = Math.max(1, diffDays(val, searchEnd) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const handleSearchEndChange = (val: string) => {
    setSearchEnd(val);
    if (event.mode === 'dateOnly' && searchStart && val >= searchStart) {
      const span = Math.max(1, diffDays(searchStart, val) + 1);
      if (durationValue > span) setDurationValue(span);
    }
  };

  const timeOptions = (start: number, end: number, step = 15) => {
    const out: number[] = [];
    for (let m = start; m <= end; m += step) out.push(m);
    return out;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateEventDatesAndDuration({
      mode: event.mode,
      searchStart,
      searchEnd,
      dayStartMin,
      dayEndMin,
      durationMode,
      durationValue,
      deadline: deadline.trim() || null,
    });

    if (!validation.ok) {
      if (validation.code === 'INVALID_DATE_RANGE') onToast(t('toastSearchEndInvalid'), 'warning');
      else if (validation.code === 'DATE_SPAN_TOO_LONG')
        onToast(t('toastDateSpanTooLong', { max: validation.maxDays || 60 }), 'warning');
      else if (validation.code === 'INVALID_DEADLINE') onToast(t('toastDeadlineInvalid'), 'warning');
      else if (validation.code === 'INVALID_DAILY_WINDOW') onToast(t('toastDailyEndInvalid'), 'warning');
      else if (validation.code === 'DURATION_EXCEEDS_RANGE')
        onToast(t('toastDurationExceedsRange', { max: validation.maxDays || maxDays }), 'warning');
      else if (validation.code === 'SLOT_DURATION_EXCEEDS_RANGE')
        onToast(t('toastSlotDurationExceedsRange'), 'warning');
      return;
    }

    setSaving(true);
    await onSave({
      title: title.trim(),
      location: location.trim(),
      description: description.trim(),
      searchStart,
      searchEnd,
      dayStartMin,
      dayEndMin,
      durationMode,
      durationValue: event.mode === 'dateOnly' ? Math.min(durationValue, maxDays) : durationValue,
      deadline: deadline.trim() || null,
      discordGuildId: selectedGuild ? selectedGuild.id : null,
      discordGuildName: selectedGuild ? selectedGuild.name : null,
      restrictToGuild: selectedGuild ? restrictToGuild : false,
      discordChannelId: selectedGuild && discordChannelId ? discordChannelId : null,
    });
    setSaving(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-modal-title"
        padding="md"
        className="w-full max-w-md space-y-3.5 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id="edit-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t('editModalTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancelBtn')}
            className="tap -mr-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1d2634] dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('eventNameLabel')}</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('locationFieldLabel')}</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="font-medium text-slate-800 dark:text-slate-200">{t('descriptionFieldLabel')}</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm sm:text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <span className="block font-medium text-slate-800 dark:text-slate-200">{t('searchStartLabel')}</span>
              <DatePicker
                value={searchStart}
                onChange={handleSearchStartChange}
                lang={lang}
                ariaLabel={t('searchStartLabel')}
              />
            </div>
            <div className="space-y-1.5">
              <span className="block font-medium text-slate-800 dark:text-slate-200">{t('searchEndLabel')}</span>
              <DatePicker
                value={searchEnd}
                min={searchStart}
                onChange={handleSearchEndChange}
                lang={lang}
                ariaLabel={t('searchEndLabel')}
              />
            </div>
          </div>

          {event.mode === 'timeSlot' && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1.5">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {t('dailyStartLabel')} (HKT)
                </span>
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
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {t('dailyEndLabel')} (HKT)
                </span>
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

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1.5">
              <span className="font-medium text-slate-800 dark:text-slate-200">{t('durationModeLabel')}</span>
              <select
                value={durationMode}
                onChange={(e) => setDurationMode(e.target.value === 'flexible' ? 'flexible' : 'fixed')}
                className={INPUT_CLASS}
              >
                <option value="fixed" disabled={event.mode === 'timeSlot' && maxHalfHours < 1}>
                  {t('targetDurationOption')}
                </option>
                <option value="flexible">{t('flexibleOption')}</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {event.mode === 'dateOnly' ? t('targetDaysLabel') : t('targetDurationLabel')}{' '}
                {event.mode === 'dateOnly' && (
                  <span className="text-slate-500 dark:text-slate-400 font-normal">
                    {t('maxDaysHint', { n: maxDays })}
                  </span>
                )}
              </span>
              {event.mode === 'dateOnly' ? (
                <input
                  type="number"
                  min={1}
                  max={maxDays}
                  value={Math.min(durationValue, maxDays)}
                  onChange={(e) => setDurationValue(Math.max(1, Number(e.target.value) || 1))}
                  className={INPUT_CLASS}
                />
              ) : (
                <select
                  value={Math.min(durationValue, Math.max(1, maxHalfHours))}
                  disabled={durationMode === 'flexible' || maxHalfHours < 1}
                  onChange={(e) => setDurationValue(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  {[1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48]
                    .filter((s) => s <= maxHalfHours)
                    .map((slots) => (
                      <option key={slots} value={slots}>
                        {t('hoursOption', { n: (slots * 0.5).toFixed(1).replace(/\.0$/, '') })}
                      </option>
                    ))}
                </select>
              )}
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="block font-medium text-slate-800 dark:text-slate-200">{t('deadlineFieldLabel')}</span>
            <DateTimePicker
              value={deadline}
              max={`${searchStart}T23:59`}
              onChange={setDeadline}
              lang={lang}
              ariaLabel={t('deadlineFieldLabel')}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#242e3d] dark:bg-[#131922]">
            <label className="block space-y-1">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                <Server className="h-3.5 w-3.5 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                <span>{t('discordGuildLabel')}</span>
              </span>
              <select
                value={discordGuildId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setDiscordGuildId(nextId);
                  if (nextId !== discordGuildId) setDiscordChannelId('');
                  if (!nextId) setRestrictToGuild(false);
                }}
                className={INPUT_CLASS}
              >
                <option value="">{t('discordGuildNone')}</option>
                {guildOptions.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>

            {selectedGuild ? (
              <div className="space-y-2">
                <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={restrictToGuild}
                    onChange={(e) => setRestrictToGuild(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
                  />
                  <span className="inline-flex items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
                    <Lock className="h-3 w-3 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                    <span>{t('restrictToGuildLabel')}</span>
                  </span>
                </label>

                {botConfigured === true && selectedBotGuild ? (
                  <label className="block space-y-1 pt-1 border-t border-slate-200/80 dark:border-[#242e3d]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-[#242e3d]">
            {onDelete ? (
              confirmingDelete ? (
                <div className="w-full rounded-xl border border-red-200 bg-red-50/80 p-3 space-y-2.5 dark:border-red-900/60 dark:bg-red-950/30">
                  <p className="text-xs font-medium text-red-800 dark:text-red-200">
                    {t('deleteEventConfirmDesc')}
                  </p>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={deleting}
                      onClick={() => setConfirmingDelete(false)}
                    >
                      {t('cancelBtn')}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      busy={deleting}
                      onClick={async () => {
                        setDeleting(true);
                        try {
                          await onDelete();
                        } finally {
                          setDeleting(false);
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{deleting ? t('deletingEventBtn') : t('confirmDeleteBtn')}</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={saving}
                  onClick={() => setConfirmingDelete(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('deleteEventBtn')}</span>
                </Button>
              )
            ) : (
              <span />
            )}

            {!confirmingDelete ? (
              <div className="flex items-center gap-2 ml-auto">
                <Button variant="secondary" disabled={deleting} onClick={onClose}>
                  {t('cancelBtn')}
                </Button>
                <Button type="submit" variant="primary" busy={saving} disabled={deleting}>
                  {t('saveChangesBtn')}
                </Button>
              </div>
            ) : null}
          </div>
        </form>
      </Card>
    </div>
  );
}
