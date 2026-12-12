'use client';

import { CalendarPlus, ExternalLink, Link2, Server, Unlink, Volume2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { Alert, Button, Card, Spinner, cx } from '@/components/ui';
import { HKT_TIMEZONE } from '@/lib/dates';
import { isDiscordActivityContext, openExternalInDiscordOrBrowser } from '@/lib/discordActivity';
import type { DiscordGuildChannels, DiscordGuildsResponse, EventWithDiscord } from '@/lib/discordFormat';
import type { EventResponseDTO } from '@/lib/types';

interface DiscordScheduledEventOption {
  id: string;
  guildId: string;
  name: string;
  scheduledStartTime: string;
  userCount: number | null;
  url: string;
}

interface DiscordEventModalProps {
  event: EventWithDiscord;
  onClose: () => void;
  onUpdated: (state?: EventResponseDTO) => Promise<void> | void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning') => void;
}

const INPUT_CLASS =
  'w-full min-h-[40px] rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-xs dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500';

export function DiscordEventModal({
  event,
  onClose,
  onUpdated,
  onToast,
}: DiscordEventModalProps) {
  const { lang, t } = useAppPreferences();
  const { guilds } = useAuth();

  const [tab, setTab] = useState<'publish' | 'link'>(
    event.status === 'confirmed' && !event.discordScheduledEventId ? 'publish' : 'link'
  );
  const [botConfigured, setBotConfigured] = useState<boolean | null>(null);
  const [botGuilds, setBotGuilds] = useState<DiscordGuildChannels[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState(
    event.discordGuildId || guilds[0]?.id || ''
  );

  // Publish state
  const [voiceChannelId, setVoiceChannelId] = useState('');
  const [postAnnouncement, setPostAnnouncement] = useState(Boolean(event.discordChannelId));

  // Link existing state
  const [loadingScheduled, setLoadingScheduled] = useState(false);
  const [scheduledEvents, setScheduledEvents] = useState<DiscordScheduledEventOption[]>([]);
  const [selectedScheduledId, setSelectedScheduledId] = useState('');
  const [eventUrlInput, setEventUrlInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/discord/guilds', { credentials: 'include', cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<DiscordGuildsResponse>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        setBotConfigured(Boolean(data.botConfigured));
        const list = Array.isArray(data.guilds) ? data.guilds : [];
        setBotGuilds(list);
        if (!selectedGuildId && list.length > 0) {
          setSelectedGuildId(list[0].id);
        }
      })
      .catch(() => {
        if (!cancelled) setBotConfigured(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!botConfigured || !selectedGuildId) {
      setScheduledEvents([]);
      return;
    }
    let cancelled = false;
    setLoadingScheduled(true);
    fetch(`/api/discord/guilds/${encodeURIComponent(selectedGuildId)}/scheduled-events`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{ botConfigured: boolean; events: DiscordScheduledEventOption[] }>)
          : null
      )
      .then((data) => {
        if (cancelled) return;
        const evs = Array.isArray(data?.events) ? data.events : [];
        setScheduledEvents(evs);
        setSelectedScheduledId((prev) =>
          evs.some((e) => e.id === prev) ? prev : evs[0]?.id || ''
        );
      })
      .catch(() => {
        if (!cancelled) setScheduledEvents([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingScheduled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botConfigured, selectedGuildId]);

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

  const selectedBotGuild = botGuilds.find((g) => g.id === selectedGuildId) || null;

  const handlePublish = async () => {
    if (!selectedGuildId) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/events/${event.id}/discord/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          guildId: selectedGuildId,
          voiceChannelId: voiceChannelId || null,
          channelId: event.discordChannelId || null,
          postAnnouncement: Boolean(postAnnouncement && event.discordChannelId),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        setErrorMsg(err?.message || t('toastActionFailed'));
        return;
      }
      await onUpdated();
      onToast(t('toastDiscordPublished'), 'success');
      onClose();
    } catch {
      setErrorMsg(t('toastActionFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLinkExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const payload = eventUrlInput.trim()
        ? { eventUrl: eventUrlInput.trim() }
        : { guildId: selectedGuildId, scheduledEventId: selectedScheduledId };

      const res = await fetch(`/api/events/${event.id}/discord/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        message?: string;
        code?: string;
        state?: EventResponseDTO;
      } | null;

      if (!res.ok) {
        if (json?.code === 'DISCORD_EVENT_NOT_FOUND') {
          setErrorMsg(t('toastDiscordEventNotFound'));
        } else {
          setErrorMsg(json?.message || t('toastActionFailed'));
        }
        return;
      }

      await onUpdated(json?.state);
      onToast(t('toastDiscordLinked'), 'success');
      onClose();
    } catch {
      setErrorMsg(t('toastActionFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlink = async () => {
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/events/${event.id}/discord/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ unlink: true }),
      });
      const json = (await res.json().catch(() => null)) as {
        state?: EventResponseDTO;
      } | null;
      if (!res.ok) {
        setErrorMsg(t('toastActionFailed'));
        return;
      }
      await onUpdated(json?.state);
      onToast(t('toastDiscordUnlinked'), 'info');
      onClose();
    } catch {
      setErrorMsg(t('toastActionFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const formatStartTime = (iso: string) => {
    if (!iso) return '';
    try {
      const formatted = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-Hant' : 'en-US', {
        timeZone: HKT_TIMEZONE,
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(iso));
      return `${formatted} HKT`;
    } catch {
      return iso;
    }
  };

  const canPublishNew =
    event.status === 'confirmed' && botConfigured === true && Boolean(selectedBotGuild);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={() => !submitting && onClose()}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="discord-event-modal-title"
        padding="md"
        className="w-full max-w-md space-y-3.5 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3
            id="discord-event-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            {t('discordEventModalTitle')}
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('cancelBtn')}
            className="tap -mr-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1d2634] dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {event.discordEventUrl ? (
          <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-3 text-xs space-y-2 dark:border-teal-800/60 dark:bg-teal-950/30">
            <div className="flex items-center justify-between gap-2">
              <a
                href={event.discordEventUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (isDiscordActivityContext() && event.discordEventUrl) {
                    e.preventDefault();
                    openExternalInDiscordOrBrowser(event.discordEventUrl);
                  }
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-brand-800 hover:underline dark:text-teal-300"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('discordEventLinkBtn')}</span>
              </a>
              <Button
                variant="danger"
                size="sm"
                disabled={submitting}
                onClick={handleUnlink}
                className="!min-h-[30px] !px-2.5"
              >
                <Unlink className="h-3 w-3" aria-hidden="true" />
                <span>{t('discordUnlinkBtn')}</span>
              </Button>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {t('discordUnlinkHint')}
            </p>
          </div>
        ) : null}

        {/* Server selector */}
        <label className="block space-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
            <Server className="h-3.5 w-3.5 text-brand-700 dark:text-teal-400" aria-hidden="true" />
            <span>{t('discordGuildLabel')}</span>
          </span>
          <select
            value={selectedGuildId}
            disabled={submitting}
            onChange={(e) => setSelectedGuildId(e.target.value)}
            className={INPUT_CLASS}
          >
            {guildOptions.length === 0 ? (
              <option value="">{t('noConnectedServers')}</option>
            ) : null}
            {guildOptions.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>

        {botConfigured === false ? (
          <Alert kind="warning">{t('discordBotNotConfiguredNote')}</Alert>
        ) : botConfigured === true && selectedGuildId && !selectedBotGuild ? (
          <Alert kind="info">{t('discordBotNotInGuildNote')}</Alert>
        ) : null}

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-[#2c384a] dark:bg-[#131922]">
          <button
            type="button"
            onClick={() => {
              setTab('link');
              setErrorMsg('');
            }}
            className={cx(
              'min-h-[34px] rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
              tab === 'link'
                ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            )}
          >
            {t('discordTabLink')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('publish');
              setErrorMsg('');
            }}
            className={cx(
              'min-h-[34px] rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
              tab === 'publish'
                ? 'bg-brand-700 text-white shadow-xs dark:bg-teal-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            )}
          >
            {t('discordTabPublish')}
          </button>
        </div>

        {errorMsg ? <Alert kind="error">{errorMsg}</Alert> : null}

        {tab === 'publish' ? (
          <div className="space-y-3 text-xs">
            {event.status !== 'confirmed' ? (
              <Alert kind="info">{t('discordConfirmRequiredToCreate')}</Alert>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    <Volume2
                      className="h-3.5 w-3.5 text-brand-700 dark:text-teal-400"
                      aria-hidden="true"
                    />
                    <span>{t('voiceChannelLabel')}</span>
                  </span>
                  <select
                    value={voiceChannelId}
                    disabled={submitting || !canPublishNew}
                    onChange={(e) => setVoiceChannelId(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">{t('voiceChannelExternalOption')}</option>
                    {(selectedBotGuild?.voiceChannels || []).map((vc) => (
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

                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="secondary" disabled={submitting} onClick={onClose}>
                    {t('cancelBtn')}
                  </Button>
                  <Button
                    variant="primary"
                    busy={submitting}
                    disabled={!canPublishNew}
                    onClick={handlePublish}
                  >
                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('discordPublishNowBtn')}</span>
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
          <form onSubmit={handleLinkExisting} className="space-y-3 text-xs">
            {botConfigured === true && selectedBotGuild ? (
              <div className="space-y-1">
                <span className="block font-medium text-slate-800 dark:text-slate-200">
                  {t('discordSelectExistingLabel')}
                </span>
                {loadingScheduled ? (
                  <div className="py-2">
                    <Spinner label={t('syncingDiscordBtn')} />
                  </div>
                ) : scheduledEvents.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-500 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-400">
                    {t('discordNoExistingEvents')}
                  </p>
                ) : (
                  <select
                    value={selectedScheduledId}
                    disabled={submitting}
                    onChange={(e) => setSelectedScheduledId(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {scheduledEvents.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name}
                        {ev.scheduledStartTime ? ` · ${formatStartTime(ev.scheduledStartTime)}` : ''}
                        {ev.userCount !== null ? ` (${ev.userCount})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ) : null}

            <label className="block space-y-1">
              <span className="block font-medium text-slate-800 dark:text-slate-200">
                {t('discordPasteUrlLabel')}
              </span>
              <input
                type="url"
                value={eventUrlInput}
                disabled={submitting}
                onChange={(e) => setEventUrlInput(e.target.value)}
                placeholder={t('discordPasteUrlPlaceholder')}
                className={INPUT_CLASS}
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" disabled={submitting} onClick={onClose}>
                {t('cancelBtn')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                busy={submitting}
                disabled={!eventUrlInput.trim() && !selectedScheduledId}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('discordLinkNowBtn')}</span>
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
