'use client';

import { ShieldCheck } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth, type DevPersona } from '@/components/AuthProvider';
import { Alert, Button, Panel } from '@/components/ui';

export function DiscordLogo({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
    </svg>
  );
}

interface SignInGateProps {
  title?: string;
  description?: string;
  nextPath?: string;
  compact?: boolean;
  onSignedIn?: () => void;
}

export function SignInGate({
  title,
  description,
  nextPath,
  compact = false,
  onSignedIn,
}: SignInGateProps) {
  const pathname = usePathname() || '/';
  const { t } = useAppPreferences();
  const {
    discordConfigured,
    devAuthEnabled,
    devLogin,
    isDiscordActivity,
    activityAuthError,
    retryActivityAuth,
  } = useAuth();
  const [busyPersona, setBusyPersona] = useState<DevPersona | null>(null);
  const [retryingActivity, setRetryingActivity] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const targetNext = nextPath || pathname;
  const discordHref = `/api/auth/discord?next=${encodeURIComponent(targetNext)}`;

  const handleRetryActivity = async () => {
    setRetryingActivity(true);
    await retryActivityAuth();
    setRetryingActivity(false);
  };

  const handleDevLogin = async (persona: DevPersona) => {
    setErrorMsg('');
    setBusyPersona(persona);
    const ok = await devLogin(persona);
    setBusyPersona(null);
    if (!ok) {
      setErrorMsg(t('toastActionFailed'));
      return;
    }
    onSignedIn?.();
  };

  const content = (
    <div className="space-y-4">
      {!compact ? (
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-teal-950/60 dark:text-teal-300">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {title || t('signInGateTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {description || t('signInGateDesc')}
            </p>
          </div>
        </div>
      ) : (
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
          {description || t('signInGateDesc')}
        </p>
      )}

      {!discordConfigured && devAuthEnabled ? (
        <Alert kind="info">{t('discordNotConfiguredHint')}</Alert>
      ) : null}

      <div className="flex flex-col gap-2.5">
        {isDiscordActivity ? (
          <Button
            variant="primary"
            busy={retryingActivity}
            onClick={handleRetryActivity}
            className="min-h-[44px] w-full !bg-[#5865F2] hover:!bg-[#4752C4]"
          >
            <DiscordLogo className="h-4 w-4 shrink-0" />
            <span>
              {activityAuthError
                ? t('discordActivityRetryBtn')
                : t('discordActivityLoading')}
            </span>
          </Button>
        ) : (
          <a
            href={discordHref}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#5865F2] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4752C4] active:bg-[#3C45A5]"
          >
            <DiscordLogo className="h-4 w-4 shrink-0" />
            <span>{t('signInWithDiscord')}</span>
          </a>
        )}
      </div>

      {isDiscordActivity && activityAuthError ? (
        <Alert kind="error">
          {t('discordActivityAuthFailed')} ({activityAuthError})
        </Alert>
      ) : null}

      {devAuthEnabled ? (
        <div className="space-y-2.5 border-t border-slate-200 pt-3.5 dark:border-[#242e3d]">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('devModeTitle')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('devModeDesc')}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button
              variant="secondary"
              size="sm"
              busy={busyPersona === 'host'}
              disabled={busyPersona !== null}
              onClick={() => handleDevLogin('host')}
              className="min-h-[40px]"
            >
              {t('signInAsHost')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              busy={busyPersona === 'member1'}
              disabled={busyPersona !== null}
              onClick={() => handleDevLogin('member1')}
              className="min-h-[40px]"
            >
              {t('signInAsMember1')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              busy={busyPersona === 'member2'}
              disabled={busyPersona !== null}
              onClick={() => handleDevLogin('member2')}
              className="min-h-[40px]"
            >
              {t('signInAsMember2')}
            </Button>
          </div>
        </div>
      ) : null}

      {errorMsg ? <Alert kind="error">{errorMsg}</Alert> : null}
    </div>
  );

  if (compact) {
    return content;
  }

  return (
    <Panel className="mx-auto max-w-xl" bodyClassName="p-5 sm:p-6">
      {content}
    </Panel>
  );
}
