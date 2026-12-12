'use client';

import { CalendarPlus, Volume2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { Card, Spinner } from '@/components/ui';
import { SLOT_STEP_MIN, formatDateSpan, formatDateWithDay, formatMinutes, parseCellKey } from '@/lib/dates';
import type { DiscordGuildChannels, DiscordGuildsResponse, EventWithDiscord } from '@/lib/discordFormat';
import type { ConsensusMatch } from '@/lib/types';

interface ConfirmSliceModalProps {
  event: EventWithDiscord;
  candidate: ConsensusMatch;
  onClose: () => void;
  onPickKeys: (keys: string[]) => boolean | void | Promise<boolean | void>;
  onPublished?: () => void | Promise<void>;
}

export function ConfirmSliceModal({
  event,
  candidate,
  onClose,
  onPickKeys,
  onPublished,
}: ConfirmSliceModalProps) {
  const { lang, t } = useAppPreferences();
  const [botConfigured, setBotConfigured] = useState(false);
  const [guildInfo, setGuildInfo] = useState<DiscordGuildChannels | null>(null);
  const [publishDiscordEvent, setPublishDiscordEvent] = useState(
    !event.discordScheduledEventId
  );
  const [voiceChannelId, setVoiceChannelId] = useState('');
  const [postAnnouncement, setPostAnnouncement] = useState(Boolean(event.discordChannelId));
  const [submitting, setSubmitting] = useState(false);

  const K = event.mode === 'timeSlot' ? event.durationValue * (30 / SLOT_STEP_MIN) : event.durationValue;
  const hasMultipleSlices =
    event.durationMode === 'fixed' && candidate.keys.length > K;
  const slices: { idx: number; label: string; keys: string[] }[] = [];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  useEffect(() => {
    if (!event.discordGuildId) {
      setBotConfigured(false);
      setGuildInfo(null);
      return;
    }
    let cancelled = false;
    fetch('/api/discord/guilds', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<DiscordGuildsResponse>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        setBotConfigured(Boolean(data.botConfigured));
        if (data.botConfigured && Array.isArray(data.guilds)) {
          const matched = data.guilds.find((g) => g.id === event.discordGuildId) || null;
          setGuildInfo(matched);
        }
      })
      .catch(() => {
        if (!cancelled) setBotConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [event.discordGuildId]);

  const handleConfirmSlice = async (keys: string[]) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await onPickKeys(keys);
      if (result === false) {
        return;
      }
      if (botConfigured && event.discordGuildId && publishDiscordEvent) {
        const res = await fetch(`/api/events/${event.id}/discord/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            guildId: event.discordGuildId,
            voiceChannelId: voiceChannelId || null,
            channelId: event.discordChannelId || null,
            postAnnouncement: Boolean(postAnnouncement && event.discordChannelId),
          }),
        }).catch(() => null);
        if (res?.ok && onPublished) {
          await onPublished();
        }
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  for (let i = 0; i <= candidate.keys.length - K; i++) {
    const sliceKeys = candidate.keys.slice(i, i + K);
    const first = parseCellKey(event.mode, sliceKeys[0]);
    const last = parseCellKey(event.mode, sliceKeys[sliceKeys.length - 1]);
    const label =
      event.mode === 'dateOnly'
        ? formatDateSpan(first.dateStr, last.dateStr, lang, true)
        : `${formatDateWithDay(first.dateStr, lang)} · ${formatMinutes(first.minute ?? 0)}–${formatMinutes(
            (last.minute ?? 0) + SLOT_STEP_MIN
          )}`;
    slices.push({ idx: i, label, keys: sliceKeys });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-slice-title"
        padding="md"
        className="w-full max-w-md space-y-3 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id="confirm-slice-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {hasMultipleSlices ? t('chooseSliceTitle') : `${t('confirmBtn')} · ${candidate.title}`}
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

        {hasMultipleSlices ? (
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {t('chooseSliceDesc', { title: candidate.title })}
          </p>
        ) : (
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {candidate.subLabel}
          </p>
        )}

        {botConfigured && guildInfo ? (
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-[#242e3d] dark:bg-[#131922]">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={publishDiscordEvent}
                disabled={submitting}
                onChange={(e) => setPublishDiscordEvent(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
              />
              <div className="space-y-0.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <CalendarPlus className="h-3.5 w-3.5 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                  <span>{t('publishDiscordEventToggle')}</span>
                </span>
                <p className="text-slate-500 dark:text-slate-400">{t('publishDiscordEventHint')}</p>
              </div>
            </label>

            {publishDiscordEvent ? (
              <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-[#242e3d]">
                <label className="block space-y-1">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    <Volume2 className="h-3.5 w-3.5 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                    <span>{t('voiceChannelLabel')}</span>
                  </span>
                  <select
                    value={voiceChannelId}
                    disabled={submitting}
                    onChange={(e) => setVoiceChannelId(e.target.value)}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-100"
                  >
                    <option value="">{t('voiceChannelExternalOption')}</option>
                    {guildInfo.voiceChannels.map((vc) => (
                      <option key={vc.id} value={vc.id}>
                        🔊 {vc.name}
                      </option>
                    ))}
                  </select>
                </label>

                {event.discordChannelId ? (
                  <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={postAnnouncement}
                      disabled={submitting}
                      onChange={(e) => setPostAnnouncement(e.target.checked)}
                      className="h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
                    />
                    <span>{t('postConfirmedSummaryLabel')}</span>
                  </label>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {submitting ? (
          <div className="flex items-center gap-2 text-xs text-brand-700 dark:text-teal-400">
            <Spinner label={t('publishingEventBtn')} />
          </div>
        ) : null}

        <div className="space-y-2 max-h-64 overflow-y-auto pr-1 text-xs sm:text-sm">
          {hasMultipleSlices ? (
            <>
              {slices.map((s) => (
                <button
                  key={s.idx}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleConfirmSlice(s.keys)}
                  className="tap w-full text-left px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:border-brand-600 hover:bg-brand-50/50 font-medium text-slate-900 dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-teal-950/30 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {s.label}
                </button>
              ))}
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleConfirmSlice(candidate.keys)}
                className="tap w-full text-left px-3.5 py-2.5 rounded-lg border border-brand-600 bg-brand-50 text-brand-800 hover:bg-brand-100/70 font-semibold dark:border-teal-600 dark:bg-teal-950/40 dark:text-teal-300 dark:hover:bg-teal-950/60 transition-colors cursor-pointer disabled:opacity-50"
              >
                {t('lockFullStretch', { title: candidate.title })}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleConfirmSlice(candidate.keys)}
              className="tap w-full text-center px-3.5 py-2.5 rounded-lg border border-brand-600 bg-brand-700 text-white hover:bg-brand-800 font-semibold dark:border-teal-500 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-50"
            >
              {t('confirmBtn')} · {candidate.title}
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}
