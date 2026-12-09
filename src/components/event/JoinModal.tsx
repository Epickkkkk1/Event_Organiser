'use client';

import { X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { SignInGate } from '@/components/SignInGate';
import { UserAvatar } from '@/components/UserAvatar';
import { Badge, Button, Card } from '@/components/ui';
import { PRESET_COLORS } from '@/lib/colors';

interface JoinModalProps {
  eventId: string;
  onClose: () => void;
  onJoin: (applySavedRoutines: boolean) => Promise<void>;
}

export function JoinModal({
  eventId,
  onClose,
  onJoin,
}: JoinModalProps) {
  const { t } = useAppPreferences();
  const { user, loading: authLoading } = useAuth();
  const accountColor = user?.defaultColor || PRESET_COLORS[0];
  const [applySavedRoutines, setApplySavedRoutines] = useState(true);
  const [submitting, setSubmitting] = useState(false);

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
    await onJoin(applySavedRoutines);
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
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5 dark:border-[#242e3d] dark:bg-[#131922]">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar
                      avatarUrl={user.avatarUrl}
                      name={displayName}
                      color={accountColor}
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

                <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2 text-xs dark:border-[#242e3d]">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span
                      className="h-3 w-3 rounded-full border border-black/15 dark:border-white/20 shrink-0"
                      style={{ backgroundColor: accountColor }}
                    />
                    <span>{t('accountColorLabel')}</span>
                  </span>
                  <Link
                    href="/account"
                    onClick={onClose}
                    className="font-medium text-brand-700 hover:underline dark:text-teal-400"
                  >
                    {t('changeColorInAccount')}
                  </Link>
                </div>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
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
