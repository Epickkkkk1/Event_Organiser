'use client';

import { useState } from 'react';
import { getVisibleRuleLabel, summarizeManualRanges, summarizeRuleExceptions } from '@/lib/consensus';
import { formatMinutes, getDayNames } from '@/lib/dates';
import type { ConsensusMatch, EventDTO, Lang, ParticipantDTO } from '@/lib/types';

interface ParticipantsTabProps {
  event: EventDTO;
  participants: ParticipantDTO[];
  activeUser: ParticipantDTO | null;
  isHost: boolean;
  lang: Lang;
  spotlightId: string | null;
  previewMatch: ConsensusMatch | null;
  localRequiredOverrides: Record<string, boolean>;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onHoverParticipant: (id: string | null) => void;
  onPinSpotlight: (id: string | null) => void;
  onHighlightOnMobileCalendar: (id: string) => void;
  onToggleRequired: (p: ParticipantDTO) => void;
  onResetLocalRequired: () => void;
  onRemoveParticipant: (pid: string) => void;
  onGotoMySchedule: () => void;
  onOpenJoinModal: () => void;
}

export function ParticipantsTab({
  event,
  participants,
  activeUser,
  isHost,
  lang,
  spotlightId,
  previewMatch,
  localRequiredOverrides,
  t,
  onHoverParticipant,
  onPinSpotlight,
  onHighlightOnMobileCalendar,
  onToggleRequired,
  onResetLocalRequired,
  onRemoveParticipant,
  onGotoMySchedule,
  onOpenJoinModal,
}: ParticipantsTabProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const responded = participants.filter((p) => p.status === 'responded');
  const pending = participants.filter((p) => p.status === 'pending');
  const hasLocalOverrides = !isHost && Object.keys(localRequiredOverrides).length > 0;
  const dayNames = getDayNames(lang);

  const isRequired = (p: ParticipantDTO): boolean => {
    if (isHost) return p.requiredByHost;
    if (Object.prototype.hasOwnProperty.call(localRequiredOverrides, p.id)) {
      return localRequiredOverrides[p.id];
    }
    return p.requiredByHost;
  };

  return (
    <div className="space-y-3">
      {hasLocalOverrides && (
        <div
          className="rounded-lg border border-[var(--primary)] p-2 text-xs flex items-center justify-between gap-2"
          style={{ background: 'color-mix(in srgb, var(--primary) 10%, var(--card))' }}
        >
          <span className="text-[var(--foreground)]">{t('whatIfActive')}</span>
          <button
            type="button"
            onClick={onResetLocalRequired}
            className="text-[var(--link)] font-medium hover:underline shrink-0 cursor-pointer"
          >
            {t('resetBtn')}
          </button>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--foreground)]">{t('joinedHeader', { n: responded.length })}</span>
          <span className="text-[var(--muted-foreground)]">{t('clickToInspect')}</span>
        </div>

        <div className="space-y-1.5">
          {responded.map((p) => {
            const req = isRequired(p);
            const isExpanded = expandedId === p.id;
            const isSpotlit = spotlightId === p.id;
            const manualRanges = summarizeManualRanges(event.mode, p.manualBusy, lang);
            const enabledRules = p.recurringRules.filter((r) => r.enabled);
            const entryCount = manualRanges.length + enabledRules.length;
            const totalBusySummary =
              entryCount === 0
                ? t('allFree')
                : t('busyEntries', {
                    n: entryCount,
                    unit: entryCount === 1 ? t('busyEntrySingular') : t('busyEntryPlural'),
                  });

            const previewBusy = previewMatch ? previewMatch.busyIds.includes(p.id) : false;

            return (
              <div
                key={p.id}
                onMouseEnter={() => onHoverParticipant(p.id)}
                onMouseLeave={() => onHoverParticipant(null)}
                className={`rounded-lg border p-2.5 transition-colors hover-soft-blue ${
                  isSpotlit ? 'spotlit-soft-blue' : 'border-[var(--card-border)] bg-[var(--content)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = isExpanded ? null : p.id;
                      setExpandedId(next);
                      onPinSpotlight(next);
                    }}
                    className="flex items-center gap-2 min-w-0 text-left flex-1 cursor-pointer"
                  >
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1 text-xs font-semibold text-[var(--foreground)]">
                        <span className="truncate">{p.name}</span>
                        {p.id === event.hostParticipantId && (
                          <span className="px-1.5 rounded bg-[var(--card)] border border-[var(--border)] text-xs font-normal text-[var(--muted-foreground)]">
                            {t('hostTag')}
                          </span>
                        )}
                        {activeUser?.id === p.id && (
                          <span className="text-xs font-normal text-[var(--primary)]">{t('youTag')}</span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--muted-foreground)]">{totalBusySummary}</div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {previewMatch && (
                      <span
                        className="px-1.5 py-0.5 rounded text-xs font-medium"
                        style={{
                          color: previewBusy ? 'var(--warning)' : 'var(--success)',
                          background: `color-mix(in srgb, ${previewBusy ? 'var(--warning)' : 'var(--success)'} 14%, transparent)`,
                        }}
                      >
                        {previewBusy ? t('busyFallback') : lang === 'zh' ? '有空' : 'Free'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleRequired(p)}
                      title={isHost ? t('requiredHostTitle') : t('requiredLocalTitle')}
                      className={`px-2 py-0.5 rounded text-xs font-medium border transition-colors cursor-pointer ${
                        req
                          ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                          : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover-soft-blue'
                      }`}
                    >
                      {t('requiredBtn')}
                    </button>
                    {isHost && p.id !== event.hostParticipantId && (
                      <button
                        type="button"
                        onClick={() => onRemoveParticipant(p.id)}
                        title={t('removeParticipantTitle')}
                        className="px-1.5 py-0.5 rounded text-xs text-[var(--muted-foreground)] hover:text-[var(--error)] cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-2 pt-2 border-t border-[var(--card-border)] space-y-1.5 text-xs">
                    {entryCount === 0 && <div className="text-[var(--success)]">{t('noUnavailMarked')}</div>}
                    {enabledRules.map((r) => {
                      const visLabel = getVisibleRuleLabel(
                        r,
                        p.id,
                        activeUser ? activeUser.id : null,
                        t('busyFallback'),
                        t('recurringBusyFallback')
                      );
                      const dayText = r.days.map((d) => dayNames[d]).join(', ');
                      const timeText =
                        event.mode === 'timeSlot' ? ` · ${formatMinutes(r.startMin)}–${formatMinutes(r.endMin)}` : '';
                      const exList = summarizeRuleExceptions(event.mode, r, lang);
                      const privacyStatus =
                        r.isPublicLabel || activeUser?.id === p.id
                          ? r.isPublicLabel
                            ? t('publicTag')
                            : t('privateTag')
                          : t('hiddenLabelTag');

                      return (
                        <div key={r.id} className="rounded bg-[var(--background)] border border-[var(--card-border)] px-2 py-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--foreground)]">↻ {visLabel}</span>
                            <span className="text-[var(--muted-foreground)]">{privacyStatus}</span>
                          </div>
                          <div className="text-[var(--muted-foreground)]">
                            {dayText}
                            {timeText}
                          </div>
                          {exList.length > 0 && (
                            <div className="text-[var(--success)] mt-0.5">
                              {t('exceptionsLabel', { list: exList.map((ex) => ex.label).join('; ') })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {manualRanges.map((mr) => (
                      <div
                        key={mr.label}
                        className="rounded bg-[var(--background)] border border-[var(--card-border)] px-2 py-1 text-[var(--muted-foreground)]"
                      >
                        {mr.label}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => onHighlightOnMobileCalendar(p.id)}
                      className="lg:hidden w-full py-1.5 rounded border border-[var(--primary)] text-[var(--primary)] font-medium hover-soft-blue transition-colors cursor-pointer"
                      style={{ background: 'color-mix(in srgb, var(--primary) 8%, var(--card))' }}
                    >
                      {t('highlightOnCalendarBtn')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5 pt-2 border-t border-[var(--card-border)]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--foreground)]">{t('wantToJoinHeader', { n: pending.length })}</span>
          <span className="text-[var(--muted-foreground)]">{t('notCountedYet')}</span>
        </div>

        {pending.length > 0 && (
          <div className="space-y-1.5">
            {pending.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--content)] hover-soft-blue p-2.5 flex items-center justify-between gap-2 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0 opacity-60" style={{ backgroundColor: p.color }} />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--foreground)] truncate">
                      {p.name}
                      {activeUser?.id === p.id && (
                        <span className="text-[var(--primary)] font-normal ml-1">{t('youTag')}</span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)]">{t('awaitingBusySlots')}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeUser?.id === p.id && (
                    <button
                      type="button"
                      onClick={onGotoMySchedule}
                      className="px-2 py-0.5 rounded bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-medium cursor-pointer"
                    >
                      {t('fillInBtn')}
                    </button>
                  )}
                  {isHost && p.id !== event.hostParticipantId && (
                    <button
                      type="button"
                      onClick={() => onRemoveParticipant(p.id)}
                      title={t('removeParticipantTitle')}
                      className="px-1.5 py-0.5 rounded text-xs text-[var(--muted-foreground)] hover:text-[var(--error)] cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pt-2 border-t border-[var(--card-border)]">
        <button
          type="button"
          onClick={onOpenJoinModal}
          className="w-full py-2 rounded-lg border border-[var(--border)] bg-[var(--secondary)] hover-soft-blue text-xs font-medium text-[var(--secondary-foreground)] transition-colors cursor-pointer"
        >
          {t('joinOrSwitchBtn')}
        </button>
      </div>
    </div>
  );
}
