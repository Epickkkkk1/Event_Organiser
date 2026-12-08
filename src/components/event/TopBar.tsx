'use client';

import { ArrowLeft, Calendar, Clock, Globe, Link2, MapPin, AlertTriangle, Moon, Pencil, Sun } from 'lucide-react';
import Link from 'next/link';
import { formatDateSpan, formatDeadline, formatMinutes } from '@/lib/dates';
import type { EventDTO, Lang, ThemeMode } from '@/lib/types';

interface TopBarProps {
  event: EventDTO;
  isHost: boolean;
  lang: Lang;
  theme: ThemeMode;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onShareLink: () => void;
  onOpenEdit: () => void;
}

export function TopBar({
  event,
  isHost,
  lang,
  theme,
  t,
  onToggleLang,
  onToggleTheme,
  onShareLink,
  onOpenEdit,
}: TopBarProps) {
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
    <header className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--card-border)]">
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)] hover:text-[var(--link)] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t('homeLinkLabel').replace('← ', '')}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--secondary)] text-[var(--secondary-foreground)] hover-soft-blue text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{theme === 'dark' ? t('themeToggleLight') : t('themeToggleDark')}</span>
          </button>

          <button
            type="button"
            onClick={onToggleLang}
            title={t('langToggleTitle')}
            className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--secondary)] text-[var(--secondary-foreground)] hover-soft-blue text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span>{t('langToggleTarget')}</span>
          </button>

          <button
            type="button"
            onClick={onShareLink}
            className="px-2.5 sm:px-3 py-1 rounded-lg border border-[var(--border)] bg-[var(--secondary)] text-[var(--secondary-foreground)] hover-soft-blue text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">{t('shareShort')}</span>
            <span className="hidden sm:inline">{t('shareLink')}</span>
          </button>

          {isHost ? (
            <button
              type="button"
              onClick={onOpenEdit}
              className="px-2.5 sm:px-3 py-1 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">{t('editShort')}</span>
              <span className="hidden sm:inline">{t('editEvent')}</span>
            </button>
          ) : (
            <span className="hidden sm:inline-block px-2.5 py-1 rounded-lg border border-[var(--card-border)] text-xs text-[var(--muted-foreground)] bg-[var(--content)]">
              {t('hostOnlyEditing')}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg sm:text-xl font-semibold text-[var(--foreground)] tracking-tight">{event.title}</h1>
          {event.status === 'confirmed' ? (
            <span
              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-[var(--success)] text-[var(--success)]"
              style={{ background: 'color-mix(in srgb, var(--success) 14%, transparent)' }}
            >
              {t('statusConfirmed')}
            </span>
          ) : (
            <span
              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-[var(--primary)] text-[var(--primary)]"
              style={{ background: 'color-mix(in srgb, var(--primary) 14%, transparent)' }}
            >
              {t('statusPolling')}
            </span>
          )}
        </div>
        <p className="text-xs text-[var(--muted-foreground)]">
          {t('hostedBy')} <span className="font-medium text-[var(--foreground)]">{event.hostName}</span>
          {event.description ? ` · ${event.description}` : ''}
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <div className="flex items-center gap-2 rounded-lg bg-[var(--content)] border border-[var(--card-border)] px-2.5 sm:px-3 py-2 min-w-0">
          <Calendar className="w-4 h-4 shrink-0 text-[var(--primary)]" />
          <div className="min-w-0">
            <div className="text-xs text-[var(--muted-foreground)]">
              {event.status === 'confirmed' ? t('confirmedDate') : t('dateWindow')}
            </div>
            <div className="font-medium text-[var(--foreground)] truncate">
              {dateDisplay}
              {event.status === 'polling' && (
                <span className="hidden sm:inline ml-1 text-[var(--primary)]">· {durationBadgeText}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-[var(--content)] border border-[var(--card-border)] px-2.5 sm:px-3 py-2 min-w-0">
          <Clock className="w-4 h-4 shrink-0 text-[var(--primary)]" />
          <div className="min-w-0">
            <div className="text-xs text-[var(--muted-foreground)]">
              {event.status === 'confirmed' ? t('confirmedTime') : t('timeWindow')}
            </div>
            <div className="font-medium text-[var(--foreground)] truncate">{timeDisplay}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-[var(--content)] border border-[var(--card-border)] px-2.5 sm:px-3 py-2 min-w-0">
          <MapPin className="w-4 h-4 shrink-0 text-[var(--primary)]" />
          <div className="min-w-0">
            <div className="text-xs text-[var(--muted-foreground)]">{t('locationLabel')}</div>
            <div className="font-medium text-[var(--foreground)] truncate">{event.location || t('tbd')}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-[var(--content)] border border-[var(--card-border)] px-2.5 sm:px-3 py-2 min-w-0">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--warning)]" />
          <div className="min-w-0">
            <div className="text-xs text-[var(--muted-foreground)]">{t('respondBy')}</div>
            <div className="font-medium text-[var(--foreground)] truncate">
              {event.deadline ? formatDeadline(event.deadline, lang) : t('noDeadline')}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
