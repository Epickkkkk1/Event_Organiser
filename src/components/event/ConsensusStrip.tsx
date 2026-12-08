'use client';

import { RefreshCw } from 'lucide-react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { Alert, Badge, Button, Card, cx } from '@/components/ui';
import { formatDateSpan, formatMinutes } from '@/lib/dates';
import type { ConsensusMatch, ConsensusResult, EventDTO } from '@/lib/types';

interface ConsensusStripProps {
  event: EventDTO;
  consensus: ConsensusResult;
  isHost: boolean;
  previewMatchId: string | null;
  onTogglePreview: (matchId: string) => void;
  onClearPreview: () => void;
  onConfirmMatch: (match: ConsensusMatch) => void;
  onUnlockEvent: () => void;
  onToggleDurationMode: () => void;
}

export function ConsensusStrip({
  event,
  consensus,
  isHost,
  previewMatchId,
  onTogglePreview,
  onClearPreview,
  onConfirmMatch,
  onUnlockEvent,
  onToggleDurationMode,
}: ConsensusStripProps) {
  const { lang, t } = useAppPreferences();

  if (event.status === 'confirmed' && event.confirmed) {
    const c = event.confirmed;
    const timeStr =
      event.mode === 'timeSlot' && c.startMin !== null && c.endMin !== null
        ? ` · ${formatMinutes(c.startMin)}–${formatMinutes(c.endMin)}`
        : ` · ${t('allDay')}`;

    return (
      <Alert
        kind="success"
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{t('confirmedBannerTitle')}</span>
            <Badge tone="success">
              {t('confirmedFreeBadge', { free: c.freeCount, total: c.respondedCount })}
            </Badge>
          </span>
        }
        action={
          isHost ? (
            <Button variant="secondary" size="sm" onClick={onUnlockEvent}>
              {t('unlockReopen')}
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {formatDateSpan(c.dateStart, c.dateEnd, lang, true)}
            {timeStr}
            {event.location ? ` · ${event.location}` : ''}
          </div>
          {c.busyNames.length > 0 ? (
            <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {t('conflictsWith', { names: c.busyNames.join(', ') })}
            </div>
          ) : (
            <div className="text-xs text-emerald-800 dark:text-emerald-300">
              {t('allRespondedAvail')}
            </div>
          )}
        </div>
      </Alert>
    );
  }

  const durationShortLabel =
    event.durationMode === 'flexible'
      ? t('flexibleShort')
      : event.mode === 'dateOnly'
      ? lang === 'zh'
        ? `${event.durationValue}天`
        : `${event.durationValue}d`
      : lang === 'zh'
      ? `${(event.durationValue * 0.5).toFixed(1).replace(/\.0$/, '')}小時`
      : `${(event.durationValue * 0.5).toFixed(1).replace(/\.0$/, '')}h`;

  return (
    <Card padding="sm" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('bestFreeWindows')}
          </h2>
          <Badge tone="neutral">
            {t('respondedCount', { responded: consensus.respondedCount })}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          {previewMatchId && (
            <Button variant="ghost" size="sm" onClick={onClearPreview} className="text-brand-700 dark:text-teal-400">
              {t('clearPreview')}
            </Button>
          )}
          {isHost && (
            <Button variant="secondary" size="sm" onClick={onToggleDurationMode}>
              <span>
                {t('durationPrefix')} <span className="font-semibold">{durationShortLabel}</span>
              </span>
              <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {consensus.matches.length === 0 ? (
        <Alert kind="warning">
          <span dangerouslySetInnerHTML={{ __html: t('noWindowWarning') }} />
        </Alert>
      ) : (
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {consensus.matches.map((m, idx) => {
            const isAllFree = m.freeCount === m.respondedCount;
            const isPreview = previewMatchId === m.id;

            return (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                onClick={() => onTogglePreview(m.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onTogglePreview(m.id);
                  }
                }}
                className={cx(
                  'shrink-0 w-52 sm:w-56 rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer text-left',
                  isPreview
                    ? 'border-brand-700 bg-brand-50/80 ring-1 ring-brand-700/25 dark:border-teal-500 dark:bg-teal-950/40 dark:ring-teal-500/30'
                    : isAllFree
                    ? 'border-emerald-300 bg-emerald-50/50 hover:border-emerald-500 dark:border-emerald-800/70 dark:bg-emerald-950/25 dark:hover:border-emerald-600'
                    : 'border-amber-300 bg-amber-50/40 hover:border-amber-500 dark:border-amber-800/60 dark:bg-amber-950/20 dark:hover:border-amber-600'
                )}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-slate-500 dark:text-slate-400">#{idx + 1}</span>
                    <Badge tone={isAllFree ? 'success' : 'warning'}>
                      {t('freeRatio', { free: m.freeCount, total: m.respondedCount })}
                    </Badge>
                  </div>
                  <div className="font-semibold text-xs text-slate-900 dark:text-slate-100 leading-snug">
                    {m.title}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    {m.subLabel}
                    {m.busyNames.length > 0 && (
                      <>
                        {' · '}
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          {t('busyNamesTag', { names: m.busyNames.join(', ') })}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-[#242e3d]">
                  <span
                    className={cx(
                      'text-xs',
                      isPreview
                        ? 'text-brand-700 dark:text-teal-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    )}
                  >
                    {isPreview ? t('previewingOnGrid') : t('clickToPreview')}
                  </span>
                  {isHost && (
                    <Button
                      variant="primary"
                      size="sm"
                      className="min-h-[32px] px-2.5 py-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        onConfirmMatch(m);
                      }}
                    >
                      {t('confirmBtn')}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
