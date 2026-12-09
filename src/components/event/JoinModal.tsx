'use client';

import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { ColorPicker } from '@/components/ColorPicker';
import { SignInGate } from '@/components/SignInGate';
import { UserAvatar } from '@/components/UserAvatar';
import { Badge, Button, Card } from '@/components/ui';
import { pickNextUnusedColor } from '@/lib/colors';
import type { ParticipantDTO } from '@/lib/types';

interface JoinModalProps {
  eventId: string;
  participants: ParticipantDTO[];
  onClose: () => void;
  onJoin: (color: string, applySavedRoutines: boolean) => Promise<void>;
}

export function JoinModal({
  eventId,
  participants,
  onClose,
  onJoin,
}: JoinModalProps) {
  const { t } = useAppPreferences();
  const { user, loading: authLoading } = useAuth();
  const usedColors = participants.map((p) => p.color);
  const [color, setColor] = useState(() => pickNextUnusedColor(usedColors));
  const [applySavedRoutines, setApplySavedRoutines] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (
      user?.defaultColor &&
      !usedColors.some((c) => c.toLowerCase() === user.defaultColor!.toLowerCase())
    ) {
      setColor(user.defaultColor);
    } else if (user?.defaultColor && usedColors.length === 0) {
      setColor(user.defaultColor);
    } else {
      setColor(pickNextUnusedColor(usedColors));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.defaultColor]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);
    await onJoin(color, applySavedRoutines);
    setSubmitting(false);
  };

  const displayName = user?.globalName || user?.username || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-modal-title"
        padding="md"
        className="w-full max-w-sm space-y-3.5 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3
            id="join-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            {t('joinModalTitle')}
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

        {!authLoading && !user ? (
          <SignInGate compact nextPath={`/e/${eventId}`} />
        ) : (
          <>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {t('joinAsDiscordDesc')}
            </p>

            {user ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-[#242e3d] dark:bg-[#131922]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar
                    avatarUrl={user.avatarUrl}
                    name={displayName}
                    color={color}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {displayName}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                      @{user.username}
                    </div>
                  </div>
                </div>
                <Badge tone="brand">Discord</Badge>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div className="space-y-1.5">
                <span className="block font-medium text-slate-800 dark:text-slate-200">
                  {t('chooseColorLabel')}
                </span>
                <ColorPicker value={color} onChange={setColor} />
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-700 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applySavedRoutines}
                  onChange={(e) => setApplySavedRoutines(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-brand-700 dark:accent-teal-500 cursor-pointer"
                />
                <div className="space-y-0.5">
                  <span className="block font-semibold text-slate-900 dark:text-slate-100">
                    {t('applySavedRoutinesJoin')}
                  </span>
                  <span className="block text-slate-500 dark:text-slate-400">
                    {t('applySavedRoutinesHint')}
                  </span>
                </div>
              </label>

              <div className="flex justify-between items-center gap-2 pt-1">
                <Button variant="secondary" onClick={onClose}>
                  {t('justViewingBtn')}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  busy={submitting}
                  disabled={!user}
                >
                  {t('joinEventBtn')}
                </Button>
              </div>
            </form>
          </>
        )}
      </Card>
    </div>
  );
}
