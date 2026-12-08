'use client';

import { AlertTriangle, ArrowLeft, Calendar, Clock, Link2, Lock, MapPin, Pencil, Server } from 'lucide-react';
import Link from 'next/link';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { UserAvatar } from '@/components/UserAvatar';
import { Badge, Button, Card } from '@/components/ui';
import { formatDateSpan, formatDeadline, formatMinutes } from '@/lib/dates';
import type { EventDTO } from '@/lib/types';

interface TopBarProps {
  event: EventDTO;
  hostAvatarUrl?: string | null;
  hostColor?: string | null;
  isHost: boolean;
  onShareLink: () => void;
  onOpenEdit: () => void;
}

export function TopBar({
  event,
  hostAvatarUrl,
  hostColor,
  isHost,
  onShareLink,
  onOpenEdit,
}: TopBarProps) {
  const { lang, t } = useAppPreferences();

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
    event.mode === 'dateOnly' ? t('allDay') : `${formatMinutes(event.dayStartMin)}–${formatMinutes(event.dayEndMin)}`;

  if (event.status === 'confirmed' && event.confirmed) {
    dateDisplay = formatDateSpan(event.confirmed.dateStart, event.confirmed.dateEnd, lang, true);
    if (event.mode === 'timeSlot' && event.confirmed.startMin !== null && event.confirmed.endMin !== null) {
      timeDisplay = `${formatMinutes(event.confirmed.startMin)}–${formatMinutes(event.confirmed.endMin)}`;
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
          ) : (
            <Badge tone="neutral" className="hidden sm:inline-flex">
              {t('hostOnlyEditing')}
            </Badge>
          )}
        </div>
      </div>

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
        <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-3 py-2 min-w-0">
          <Calendar className="w-4 h-4 shrink-0 text-brand-700 dark:text-teal-400" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {event.status === 'confirmed' ? t('confirmedDate') : t('dateWindow')}
            </div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {dateDisplay}
              {event.status === 'polling' && (
                <span className="hidden sm:inline ml-1 font-medium text-brand-700 dark:text-teal-400">
                  · {durationBadgeText}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-3 py-2 min-w-0">
          <Clock className="w-4 h-4 shrink-0 text-brand-700 dark:text-teal-400" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {event.status === 'confirmed' ? t('confirmedTime') : t('timeWindow')}
            </div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{timeDisplay}</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-3 py-2 min-w-0">
          <MapPin className="w-4 h-4 shrink-0 text-brand-700 dark:text-teal-400" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('locationLabel')}</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {event.location || t('tbd')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 border border-slate-200 dark:bg-[#131922] dark:border-[#242e3d] px-3 py-2 min-w-0">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('respondBy')}</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {event.deadline ? formatDeadline(event.deadline, lang) : t('noDeadline')}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
