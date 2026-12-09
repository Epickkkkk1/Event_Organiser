'use client';

import { AtSign, Check, LogOut, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { UserAvatar } from '@/components/UserAvatar';
import { Alert, Badge, Button, cx } from '@/components/ui';
import { getVisibleRuleLabel, summarizeManualRanges, summarizeRuleExceptions } from '@/lib/consensus';
import { formatDateSpan, formatMinutes, getDayNames } from '@/lib/dates';
import { formatPendingMentions } from '@/lib/discordFormat';
import type { ConsensusMatch, EventDTO, ParticipantDTO } from '@/lib/types';

interface ParticipantsTabProps {
  event: EventDTO;
  participants: ParticipantDTO[];
  activeUser: ParticipantDTO | null;
  isHost: boolean;
  spotlightId: string | null;
  previewMatch: ConsensusMatch | null;
  localRequiredOverrides: Record<string, boolean>;
  onHoverParticipant: (id: string | null) => void;
  onPinSpotlight: (id: string | null) => void;
  onHighlightOnMobileCalendar: (id: string) => void;
  onToggleRequired: (p: ParticipantDTO) => void;
  onResetLocalRequired: () => void;
  onRemoveParticipant: (pid: string) => void;
  onLeaveEvent?: () => void;
  onGotoMySchedule: () => void;
  onOpenJoinModal: () => void;
}

export function ParticipantsTab({
  event,
  participants,
  activeUser,
  isHost,
  spotlightId,
  previewMatch,
  localRequiredOverrides,
  onHoverParticipant,
  onPinSpotlight,
  onHighlightOnMobileCalendar,
  onToggleRequired,
  onResetLocalRequired,
  onRemoveParticipant,
  onLeaveEvent,
  onGotoMySchedule,
  onOpenJoinModal,
}: ParticipantsTabProps) {
  const { lang, t } = useAppPreferences();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedMentions, setCopiedMentions] = useState(false);
  const responded = participants.filter((p) => p.status === 'responded');
  const pending = participants.filter((p) => p.status === 'pending');
  const pendingMentionsText = formatPendingMentions(participants);
  const pendingMentionCount = pending.filter((p) => Boolean(p.discordUserId)).length;
  const hasLocalOverrides = !isHost && Object.keys(localRequiredOverrides).length > 0;
  const dayNames = getDayNames(lang);

  const handleCopyPendingMentions = async () => {
    if (!pendingMentionsText) return;
    try {
      await navigator.clipboard.writeText(pendingMentionsText);
    } catch {
      // ignore clipboard restrictions
    }
    setCopiedMentions(true);
    setTimeout(() => setCopiedMentions(false), 2000);
  };

  const isRequired = (p: ParticipantDTO): boolean => {
    if (isHost) return p.requiredByHost;
    if (Object.prototype.hasOwnProperty.call(localRequiredOverrides, p.id)) {
      return localRequiredOverrides[p.id];
    }
    return p.requiredByHost;
  };

  return (
    <div className="space-y-3.5">
      {hasLocalOverrides && (
        <Alert
          kind="info"
          action={
            <Button variant="ghost" size="sm" onClick={onResetLocalRequired} className="text-brand-700 dark:text-teal-300">
              {t('resetBtn')}
            </Button>
          }
        >
          {t('whatIfActive')}
        </Alert>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {t('joinedHeader', { n: responded.length })}
          </span>
          <span className="text-slate-500 dark:text-slate-400">{t('clickToInspect')}</span>
        </div>

        <div className="space-y-2">
          {responded.map((p) => {
            const req = isRequired(p);
            const isExpanded = expandedId === p.id;
            const isSpotlit = spotlightId === p.id;
            const manualRanges = summarizeManualRanges(event.mode, p.manualBusy, lang);
            const enabledRules = p.recurringRules.filter((r) => r.enabled);
            const accountBlocks = p.accountBusyBlocks || [];
            const entryCount = manualRanges.length + enabledRules.length + accountBlocks.length;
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
                className={cx(
                  'rounded-xl border p-2.5 transition-colors',
                  isSpotlit
                    ? 'border-brand-600 bg-brand-50/70 dark:border-teal-500 dark:bg-teal-950/35'
                    : 'border-slate-200 bg-slate-50/80 hover:border-brand-500/60 hover:bg-brand-50/30 dark:border-[#242e3d] dark:bg-[#131922] dark:hover:border-teal-700'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = isExpanded ? null : p.id;
                      setExpandedId(next);
                      onPinSpotlight(next);
                    }}
                    className="flex items-center gap-2.5 min-w-0 min-h-[36px] text-left flex-1 cursor-pointer"
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <UserAvatar
                      avatarUrl={p.avatarUrl}
                      name={p.name}
                      color={p.color}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <span className="truncate">{p.name}</span>
                        {p.id === event.hostParticipantId && (
                          <Badge tone="neutral" className="px-1.5 py-0 text-[11px] leading-4">
                            {t('hostTag')}
                          </Badge>
                        )}
                        {activeUser?.id === p.id && (
                          <span className="text-xs font-medium text-brand-700 dark:text-teal-400">
                            {t('youTag')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{totalBusySummary}</div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {previewMatch && (
                      <Badge tone={previewBusy ? 'warning' : 'success'} className="px-1.5 py-0 text-[11px]">
                        {previewBusy ? t('busyFallback') : lang === 'zh' ? '有空' : 'Free'}
                      </Badge>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleRequired(p)}
                      title={isHost ? t('requiredHostTitle') : t('requiredLocalTitle')}
                      className={cx(
                        'min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                        req
                          ? 'border-brand-700 bg-brand-700 text-white dark:border-teal-600 dark:bg-teal-600'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-300 dark:hover:bg-[#1d2634]'
                      )}
                    >
                      {t('requiredBtn')}
                    </button>
                    {isHost && p.id !== event.hostParticipantId && (
                      <button
                        type="button"
                        onClick={() => onRemoveParticipant(p.id)}
                        title={t('removeParticipantTitle')}
                        aria-label={t('removeParticipantTitle')}
                        className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    {!isHost && activeUser?.id === p.id && p.id !== event.hostParticipantId && onLeaveEvent && (
                      <button
                        type="button"
                        onClick={onLeaveEvent}
                        title={t('leaveEventBtn')}
                        aria-label={t('leaveEventBtn')}
                        className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/80 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3 h-3" aria-hidden="true" />
                        <span>{t('leaveEventShort')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-200 dark:border-[#242e3d] space-y-1.5 text-xs">
                    {entryCount === 0 && (
                      <div className="font-medium text-emerald-700 dark:text-emerald-400">{t('noUnavailMarked')}</div>
                    )}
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
                        <div
                          key={r.id}
                          className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 dark:bg-[#161d27] dark:border-[#242e3d]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">↻ {visLabel}</span>
                            <span className="text-slate-500 dark:text-slate-400">{privacyStatus}</span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">
                            {dayText}
                            {timeText}
                          </div>
                          {exList.length > 0 && (
                            <div className="text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {t('exceptionsLabel', { list: exList.map((ex) => ex.label).join('; ') })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {manualRanges.map((mr) => (
                      <div
                        key={mr.label}
                        className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-slate-600 dark:bg-[#161d27] dark:border-[#242e3d] dark:text-slate-300"
                      >
                        {mr.label}
                      </div>
                    ))}
                    {accountBlocks.map((b) => {
                      const span = formatDateSpan(b.dateStart, b.dateEnd, lang);
                      const timeStr =
                        b.startMin !== null && b.endMin !== null
                          ? `${formatMinutes(b.startMin)}–${formatMinutes(b.endMin)}`
                          : t('allDayBusyTag');
                      const isOwnerOrPublic = activeUser?.id === p.id || b.isPublicLabel;
                      const labelText = isOwnerOrPublic && b.label ? b.label : t('busyFallback');
                      return (
                        <div
                          key={b.id}
                          className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-slate-600 flex items-center justify-between gap-2 dark:bg-[#161d27] dark:border-[#242e3d] dark:text-slate-300"
                        >
                          <span className="truncate">
                            {span} · {timeStr} · {labelText}
                          </span>
                          {b.source === 'confirmedEvent' && b.eventId ? (
                            <Link
                              href={`/e/${b.eventId}`}
                              className="shrink-0 text-[11px] font-medium text-brand-700 hover:underline dark:text-teal-400"
                            >
                              {t('viewEventLink')}
                            </Link>
                          ) : null}
                        </div>
                      );
                    })}
                    <Button
                      variant="secondary"
                      size="sm"
                      block
                      onClick={() => onHighlightOnMobileCalendar(p.id)}
                      className="lg:hidden min-h-[40px] border-brand-600 text-brand-700 bg-brand-50/60 hover:bg-brand-100/70 dark:border-teal-600 dark:text-teal-300 dark:bg-teal-950/30 dark:hover:bg-teal-950/50"
                    >
                      {t('highlightOnCalendarBtn')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-2 pt-2.5 border-t border-slate-200 dark:border-[#242e3d]">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {t('wantToJoinHeader', { n: pending.length })}
          </span>
          <span className="text-slate-500 dark:text-slate-400">{t('notCountedYet')}</span>
        </div>

        {isHost && pendingMentionsText ? (
          <Button
            variant="secondary"
            size="sm"
            block
            onClick={handleCopyPendingMentions}
            className="min-h-[36px]"
          >
            {copiedMentions ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <AtSign className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {copiedMentions
                ? t('copiedMentionsLabel', { n: pendingMentionCount })
                : t('copyPendingMentionsBtn')}
            </span>
          </Button>
        ) : null}

        {pending.length > 0 && (
          <div className="space-y-1.5">
            {pending.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-2.5 flex items-center justify-between gap-2 dark:border-[#2c384a] dark:bg-[#131922]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0 opacity-70" style={{ backgroundColor: p.color }} />
                  <UserAvatar
                    avatarUrl={p.avatarUrl}
                    name={p.name}
                    color={p.color}
                    size="xs"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {p.name}
                      {activeUser?.id === p.id && (
                        <span className="text-brand-700 dark:text-teal-400 font-medium ml-1">{t('youTag')}</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{t('awaitingBusySlots')}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeUser?.id === p.id && (
                    <Button variant="primary" size="sm" onClick={onGotoMySchedule} className="min-h-[34px]">
                      {t('fillInBtn')}
                    </Button>
                  )}
                  {isHost && p.id !== event.hostParticipantId && (
                    <button
                      type="button"
                      onClick={() => onRemoveParticipant(p.id)}
                      title={t('removeParticipantTitle')}
                      aria-label={t('removeParticipantTitle')}
                      className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {!isHost && activeUser?.id === p.id && p.id !== event.hostParticipantId && onLeaveEvent && (
                    <button
                      type="button"
                      onClick={onLeaveEvent}
                      title={t('leaveEventBtn')}
                      aria-label={t('leaveEventBtn')}
                      className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/80 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3 h-3" aria-hidden="true" />
                      <span>{t('leaveEventShort')}</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {!activeUser && (
        <div className="pt-2.5 border-t border-slate-200 dark:border-[#242e3d]">
          <Button variant="primary" block onClick={onOpenJoinModal} className="min-h-[44px] sm:min-h-[38px]">
            {t('joinEventBtn')}
          </Button>
        </div>
      )}
    </div>
  );
}
