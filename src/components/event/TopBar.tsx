'use client';

import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CalendarPlus,
  Clock,
  ExternalLink,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Pencil,
  RefreshCw,
  Send,
  Server,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { UserAvatar } from '@/components/UserAvatar';
import { Alert, Badge, Button, Card, cx } from '@/components/ui';
import { formatDateSpan, formatDeadline, formatMinutes } from '@/lib/dates';
import { isDiscordActivityContext, openExternalInDiscordOrBrowser } from '@/lib/discordActivity';
import type { EventWithDiscord } from '@/lib/discordFormat';

interface TopBarProps {
  event: EventWithDiscord;
  hostAvatarUrl?: string | null;
  hostColor?: string | null;
  isHost: boolean;
  hasJoined?: boolean;
  leavingEvent?: boolean;
  syncingDiscord?: boolean;
  onShareLink: () => void;
  onOpenEdit: () => void;
  onJoinEvent?: () => void;
  onLeaveEvent?: () => void;
  onSyncDiscord?: () => void;
  onOpenDiscordEventModal?: () => void;
}

export function TopBar({
  event,
  hostAvatarUrl,
  hostColor,
  isHost,
  hasJoined = false,
  leavingEvent = false,
  syncingDiscord = false,
  onShareLink,
  onOpenEdit,
  onJoinEvent,
  onLeaveEvent,
  onSyncDiscord,
  onOpenDiscordEventModal,
}: TopBarProps) {
  const { lang, t } = useAppPreferences();
  const [postingDiscord, setPostingDiscord] = useState(false);
  const [discordPrompt, setDiscordPrompt] = useState<{
    kind: 'info' | 'success' | 'warning' | 'error';
    msg: string;
    showEditAction?: boolean;
  } | null>(null);

  const handleAnnounceDiscord = async () => {
    if (!event.discordChannelId) {
      setDiscordPrompt({
        kind: 'info',
        msg: t('discordNoChannelPrompt'),
        showEditAction: true,
      });
      return;
    }

    setPostingDiscord(true);
    setDiscordPrompt(null);
    try {
      const res = await fetch(`/api/events/${event.id}/discord/announce`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ channelId: event.discordChannelId }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { message?: string } | null;
        setDiscordPrompt({
          kind: 'error',
          msg: errData?.message || t('discordAnnounceFailed'),
        });
      } else {
        setDiscordPrompt({
          kind: 'success',
          msg: t('discordAnnounceSuccess'),
        });
      }
    } catch {
      setDiscordPrompt({
        kind: 'error',
        msg: t('discordAnnounceFailed'),
      });
    } finally {
      setPostingDiscord(false);
    }
  };

  const durationBadgeText =
    event.durationMode === 'flexible'
      ? t('flexibleLength')
      : event.mode === 'dateOnly'
      ? t('needDays', {
          n: event.durationValue,
          unit: event.durationValue === 1 ? t('daySingular') : t('dayPlural'),
        })
      : t('needHours', { n: (event.durationValue * 0.5).toFixed(1).replace(/\.0$/, '') });

  let dateDisplay = formatDateSpan(event.searchStart, event.searchEnd, lang, true);
  let timeDisplay =
    event.mode === 'dateOnly' ? t('allDay') : `${formatMinutes(event.dayStartMin)}–${formatMinutes(event.dayEndMin)} HKT`;

  if (event.status === 'confirmed' && event.confirmed) {
    dateDisplay = formatDateSpan(event.confirmed.dateStart, event.confirmed.dateEnd, lang, true);
    if (event.mode === 'timeSlot' && event.confirmed.startMin !== null && event.confirmed.endMin !== null) {
      timeDisplay = `${formatMinutes(event.confirmed.startMin)}–${formatMinutes(event.confirmed.endMin)} HKT`;
    }
  }

  return (
    <Card as="section" padding="sm" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#242e3d]">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 min-h-[36px] text-xs font-medium text-brand-700 hover:text-brand-800 dark:text-teal-400 dark:hover:text-teal-300 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('homeLinkLabel').replace('← ', '')}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {event.discordEventUrl ? (
            <>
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
                className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-brand-600/40 bg-brand-50/70 px-3 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-100/70 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-300 dark:hover:bg-teal-950/60 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('discordEventLinkBtn')}</span>
              </a>
              {onSyncDiscord ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={syncingDiscord}
                  onClick={onSyncDiscord}
                  className="min-h-[40px] sm:min-h-[36px]"
                >
                  <RefreshCw
                    className={cx('w-3.5 h-3.5 shrink-0', syncingDiscord && 'animate-spin')}
                    aria-hidden="true"
                  />
                  <span>{syncingDiscord ? t('syncingDiscordBtn') : t('syncDiscordBtn')}</span>
                </Button>
              ) : null}
            </>
          ) : isHost && onOpenDiscordEventModal ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenDiscordEventModal}
              className="min-h-[40px] sm:min-h-[36px]"
            >
              <CalendarPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('linkDiscordEventBtn')}</span>
            </Button>
          ) : null}

          <Button
            variant="secondary"
            size="sm"
            onClick={onShareLink}
            className="min-h-[40px] sm:min-h-[36px]"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">{t('shareShort')}</span>
            <span className="hidden sm:inline">{t('shareLink')}</span>
          </Button>

          {isHost ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                busy={postingDiscord}
                onClick={handleAnnounceDiscord}
                className="min-h-[40px] sm:min-h-[36px]"
              >
                {!postingDiscord && <Send className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                <span>{postingDiscord ? t('postingToDiscordBtn') : t('postUpdateInDiscordBtn')}</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={onOpenEdit}
                className="min-h-[40px] sm:min-h-[36px]"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{t('editShort')}</span>
                <span className="hidden sm:inline">{t('editEvent')}</span>
              </Button>
            </>
          ) : (
            <>
              {!hasJoined && onJoinEvent ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onJoinEvent}
                  className="min-h-[40px] sm:min-h-[36px]"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('joinEventBtn')}</span>
                </Button>
              ) : hasJoined && onLeaveEvent ? (
                <Button
                  variant="danger"
                  size="sm"
                  busy={leavingEvent}
                  onClick={onLeaveEvent}
                  className="min-h-[40px] sm:min-h-[36px]"
                >
                  {!leavingEvent && <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  <span className="sm:hidden">{t('leaveEventShort')}</span>
                  <span className="hidden sm:inline">{t('leaveEventBtn')}</span>
                </Button>
              ) : null}
              <Badge tone="neutral" className="hidden sm:inline-flex">
                {t('hostOnlyEditing')}
              </Badge>
            </>
          )}
        </div>
      </div>

      {discordPrompt ? (
        <Alert
          kind={discordPrompt.kind}
          action={
            <div className="flex items-center gap-2">
              {discordPrompt.showEditAction ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setDiscordPrompt(null);
                    onOpenEdit();
                  }}
                >
                  {t('discordOpenEditToLinkBtn')}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDiscordPrompt(null)}
                aria-label={t('cancelBtn')}
              >
                ×
              </Button>
            </div>
          }
        >
          {discordPrompt.msg}
        </Alert>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {event.title}
          </h1>
          <Badge tone={event.status === 'confirmed' ? 'success' : 'brand'}>
            {event.status === 'confirmed' ? t('statusConfirmed') : t('statusPolling')}
          </Badge>
          {event.discordGuildName ? (
            <Badge tone="neutral">
              {event.restrictToGuild ? (
                <Lock className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Server className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{event.discordGuildName}</span>
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          <span>{t('hostedBy')}</span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
            <UserAvatar
              avatarUrl={hostAvatarUrl}
              name={event.hostName}
              color={hostColor}
              size="xs"
            />
            <span>{event.hostName}</span>
          </span>
          {event.description ? <span>· {event.description}</span> : null}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <div className="flex items-start gap-2 sm:gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-2.5 sm:px-3 py-2 min-w-0">
          <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4 mt-0.5 shrink-0 text-brand-700 dark:text-teal-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {event.status === 'confirmed' ? t('confirmedDate') : t('dateWindow')}
            </div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 break-words leading-snug">
              {dateDisplay}
              {event.status === 'polling' && (
                <span className="hidden sm:inline ml-1 font-medium text-brand-700 dark:text-teal-400">
                  · {durationBadgeText}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 sm:gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-2.5 sm:px-3 py-2 min-w-0">
          <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 mt-0.5 shrink-0 text-brand-700 dark:text-teal-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {event.status === 'confirmed' ? t('confirmedTime') : t('timeWindow')}
            </div>
            <div className="font-semibold text-[11px] sm:text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap leading-snug">
              {timeDisplay}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 sm:gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-2.5 sm:px-3 py-2 min-w-0">
          <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 mt-0.5 shrink-0 text-brand-700 dark:text-teal-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('locationLabel')}</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 break-words leading-snug">
              {event.location || t('tbd')}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 sm:gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-2.5 sm:px-3 py-2 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 sm:w-4 sm:h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('respondBy')}</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 break-words leading-snug">
              {event.deadline ? formatDeadline(event.deadline, lang) : t('noDeadline')}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
