'use client';

import { formatDateSpan, formatMinutes } from '@/lib/dates';
import type { ConsensusMatch, ConsensusResult, EventDTO, Lang } from '@/lib/types';

interface ConsensusStripProps {
  event: EventDTO;
  consensus: ConsensusResult;
  isHost: boolean;
  lang: Lang;
  previewMatchId: string | null;
  t: (key: string, vars?: Record<string, string | number>) => string;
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
  lang,
  previewMatchId,
  t,
  onTogglePreview,
  onClearPreview,
  onConfirmMatch,
  onUnlockEvent,
  onToggleDurationMode,
}: ConsensusStripProps) {
  if (event.status === 'confirmed' && event.confirmed) {
    const c = event.confirmed;
    const timeStr =
      event.mode === 'timeSlot' && c.startMin !== null && c.endMin !== null
        ? ` · ${formatMinutes(c.startMin)}–${formatMinutes(c.endMin)}`
        : ` · ${t('allDay')}`;

    return (
      <div
        className="rounded-xl border border-[var(--success)] p-3.5 flex flex-wrap items-center justify-between gap-3"
        style={{ background: 'color-mix(in srgb, var(--success) 10%, var(--card))' }}
      >
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--success)]">
            <span>{t('confirmedBannerTitle')}</span>
            <span className="px-2 py-0.5 rounded-full border border-[var(--success)] text-xs">
              {t('confirmedFreeBadge', { free: c.freeCount, total: c.respondedCount })}
            </span>
          </div>
          <div className="text-sm font-semibold text-[var(--foreground)]">
            {formatDateSpan(c.dateStart, c.dateEnd, lang, true)}
            {timeStr}
            {event.location ? ` · ${event.location}` : ''}
          </div>
          {c.busyNames.length > 0 ? (
            <div className="text-xs text-[var(--warning)]">
              {t('conflictsWith', { names: c.busyNames.join(', ') })}
            </div>
          ) : (
            <div className="text-xs text-[var(--muted-foreground)]">{t('allRespondedAvail')}</div>
          )}
        </div>
        {isHost && (
          <button
            type="button"
            onClick={onUnlockEvent}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover-soft-blue text-xs font-medium text-[var(--foreground)] transition-colors cursor-pointer"
          >
            {t('unlockReopen')}
          </button>
        )}
      </div>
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
    <div className="rounded-xl bg-[var(--card)] border border-[var(--border)] p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">{t('bestFreeWindows')}</h2>
          <span className="text-xs text-[var(--muted-foreground)]">
            {t('respondedCount', { responded: consensus.respondedCount })}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {previewMatchId && (
            <button
              type="button"
              onClick={onClearPreview}
              className="text-xs text-[var(--link)] hover:underline cursor-pointer"
            >
              {t('clearPreview')}
            </button>
          )}
          {isHost && (
            <button
              type="button"
              onClick={onToggleDurationMode}
              className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--content)] hover-soft-blue text-xs text-[var(--foreground)] transition-colors cursor-pointer"
            >
              {t('durationPrefix')} <span className="font-medium">{durationShortLabel}</span> ↻
            </button>
          )}
        </div>
      </div>

      {consensus.matches.length === 0 ? (
        <div
          className="rounded-lg border border-[var(--warning)] p-3 text-xs text-[var(--foreground)]"
          style={{ background: 'color-mix(in srgb, var(--warning) 10%, var(--card))' }}
          dangerouslySetInnerHTML={{ __html: t('noWindowWarning') }}
        />
      ) : (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {consensus.matches.map((m, idx) => {
            const isAllFree = m.freeCount === m.respondedCount;
            const isPreview = previewMatchId === m.id;
            const borderColor = isPreview ? 'var(--primary)' : isAllFree ? 'var(--success)' : 'var(--warning)';
            const bgStyle = isPreview
              ? 'color-mix(in srgb, var(--primary) 12%, var(--content))'
              : isAllFree
              ? 'color-mix(in srgb, var(--success) 8%, var(--content))'
              : 'var(--content)';

            return (
              <div
                key={m.id}
                onClick={() => onTogglePreview(m.id)}
                className="shrink-0 w-48 sm:w-56 rounded-lg border p-2.5 flex flex-col justify-between gap-2 transition-colors cursor-pointer hover-soft-blue"
                style={{ borderColor, background: bgStyle }}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-[var(--muted-foreground)]">#{idx + 1}</span>
                    <span
                      className="px-1.5 py-0.5 rounded font-semibold text-xs"
                      style={{
                        color: isAllFree ? 'var(--success)' : 'var(--warning)',
                        background: `color-mix(in srgb, ${isAllFree ? 'var(--success)' : 'var(--warning)'} 14%, transparent)`,
                      }}
                    >
                      {t('freeRatio', { free: m.freeCount, total: m.respondedCount })}
                    </span>
                  </div>
                  <div className="font-semibold text-xs text-[var(--foreground)] leading-snug">{m.title}</div>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    {m.subLabel}
                    {m.busyNames.length > 0 && (
                      <>
                        {' · '}
                        <span className="text-[var(--warning)]">{t('busyNamesTag', { names: m.busyNames.join(', ') })}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--card-border)]">
                  <span className={`text-xs ${isPreview ? 'text-[var(--primary)] font-medium' : 'text-[var(--muted-foreground)]'}`}>
                    {isPreview ? t('previewingOnGrid') : t('clickToPreview')}
                  </span>
                  {isHost && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onConfirmMatch(m);
                      }}
                      className="px-2 py-0.5 rounded bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-medium hover:opacity-90 cursor-pointer"
                    >
                      {t('confirmBtn')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
