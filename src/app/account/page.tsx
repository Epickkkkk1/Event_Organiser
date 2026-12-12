'use client';

import {
  Check,
  Globe,
  LogOut,
  Moon,
  Server,
  Sun,
  Wrench,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { AccountBusyBlocksPanel } from '@/components/AccountBusyBlocksPanel';
import { AccountRoutinesPanel } from '@/components/AccountRoutinesPanel';
import { useAuth, type DevPersona } from '@/components/AuthProvider';
import { ColorPicker } from '@/components/ColorPicker';
import { PersonalCalendar } from '@/components/PersonalCalendar';
import { SignInGate } from '@/components/SignInGate';
import { UserAvatar } from '@/components/UserAvatar';
import {
  Alert,
  Badge,
  Button,
  Card,
  PageHeader,
  Panel,
  Skeleton,
  cx,
} from '@/components/ui';
import { isValidHexColor, normalizeHexColor, PRESET_COLORS } from '@/lib/colors';

function AccountContent() {
  const searchParams = useSearchParams();
  const { lang, theme, setLang, setTheme, t } = useAppPreferences();
  const {
    user,
    guilds,
    takenColors,
    loading: authLoading,
    devAuthEnabled,
    logout,
    devLogin,
    updateDefaultColor,
  } = useAuth();

  const [color, setColor] = useState<string>(PRESET_COLORS[0]);
  const [savingColor, setSavingColor] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [colorErrorMsg, setColorErrorMsg] = useState<string | null>(null);
  const [switchingPersona, setSwitchingPersona] = useState<DevPersona | null>(
    null
  );
  const [scheduleRefreshKey, setScheduleRefreshKey] = useState(0);
  const bumpScheduleRefresh = () => setScheduleRefreshKey((k) => k + 1);

  const oauthError = searchParams?.get('error');

  useEffect(() => {
    if (user?.defaultColor) {
      setColor(user.defaultColor);
    } else {
      setColor(PRESET_COLORS[0]);
    }
    setColorErrorMsg(null);
  }, [user?.id, user?.defaultColor]);

  const isSelectedColorTaken =
    isValidHexColor(color) && takenColors.includes(normalizeHexColor(color));

  const handleSaveColor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setColorErrorMsg(null);
    setSavedBanner(false);
    if (isSelectedColorTaken) {
      setColorErrorMsg(t('colorAlreadyTaken'));
      return;
    }
    setSavingColor(true);
    const result = await updateDefaultColor(color);
    setSavingColor(false);
    if (!result.ok) {
      setColorErrorMsg(
        result.errorCode === 'COLOR_ALREADY_TAKEN'
          ? t('colorAlreadyTaken')
          : t('toastActionFailed')
      );
      return;
    }
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2600);
  };

  const handleSwitchPersona = async (persona: DevPersona) => {
    setSwitchingPersona(persona);
    await devLogin(persona);
    setSwitchingPersona(null);
  };

  const displayName = user?.globalName || user?.username || '';

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: '/', label: t('backToEvents') }}
        title={t('accountPageTitle')}
        subtitle={
          user
            ? t('signedInAs', { name: displayName })
            : t('accountPageDesc')
        }
        action={
          user ? (
            <Button variant="secondary" size="sm" onClick={() => logout()}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{t('signOutBtn')}</span>
            </Button>
          ) : undefined
        }
      />

      {oauthError === 'discord_not_configured' ? (
        <Alert kind="error">{t('oauthErrorNotConfigured')}</Alert>
      ) : oauthError === 'guild_not_allowed' ? (
        <Alert kind="error">{t('oauthErrorGuildNotAllowed')}</Alert>
      ) : oauthError === 'oauth_denied' ? (
        <Alert kind="error">{t('oauthErrorDenied')}</Alert>
      ) : oauthError === 'oauth_state_mismatch' ? (
        <Alert kind="error">{t('oauthErrorStateMismatch')}</Alert>
      ) : oauthError === 'oauth_token_failed' ? (
        <Alert kind="error">{t('oauthErrorTokenFailed')}</Alert>
      ) : oauthError === 'oauth_profile_failed' ? (
        <Alert kind="error">{t('oauthErrorProfileFailed')}</Alert>
      ) : oauthError ? (
        <Alert kind="error">{t('oauthErrorFailed')}</Alert>
      ) : null}

      {!authLoading && !user ? <SignInGate nextPath="/account" /> : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <Panel
          className="lg:col-span-6"
          title={t('preferencesTitle')}
          bodyClassName="space-y-5"
        >
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('themeLabel')}
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
                className={cx(
                  'flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer',
                  theme === 'light'
                    ? 'border-brand-700 bg-brand-50 text-brand-800 ring-1 ring-brand-700 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200 dark:ring-teal-500'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-300 dark:hover:bg-[#1d2634]'
                )}
              >
                <Sun className="h-4 w-4 text-amber-500" aria-hidden="true" />
                <span>{t('themeLight')}</span>
              </button>

              <button
                type="button"
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
                className={cx(
                  'flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer',
                  theme === 'dark'
                    ? 'border-brand-700 bg-brand-50 text-brand-800 ring-1 ring-brand-700 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200 dark:ring-teal-500'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-300 dark:hover:bg-[#1d2634]'
                )}
              >
                <Moon
                  className="h-4 w-4 text-brand-700 dark:text-teal-400"
                  aria-hidden="true"
                />
                <span>{t('themeDark')}</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('languageLabel')}
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}
                className={cx(
                  'flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer',
                  lang === 'en'
                    ? 'border-brand-700 bg-brand-50 text-brand-800 ring-1 ring-brand-700 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200 dark:ring-teal-500'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-300 dark:hover:bg-[#1d2634]'
                )}
              >
                <Globe
                  className="h-4 w-4 text-brand-700 dark:text-teal-400"
                  aria-hidden="true"
                />
                <span>English</span>
              </button>

              <button
                type="button"
                aria-pressed={lang === 'zh'}
                onClick={() => setLang('zh')}
                className={cx(
                  'flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer',
                  lang === 'zh'
                    ? 'border-brand-700 bg-brand-50 text-brand-800 ring-1 ring-brand-700 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200 dark:ring-teal-500'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#242e3d] dark:bg-[#131922] dark:text-slate-300 dark:hover:bg-[#1d2634]'
                )}
              >
                <Globe
                  className="h-4 w-4 text-brand-700 dark:text-teal-400"
                  aria-hidden="true"
                />
                <span>繁體中文</span>
              </button>
            </div>
          </div>
        </Panel>

        {authLoading ? (
          <Panel className="lg:col-span-6" bodyClassName="space-y-4">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-10 w-full" />
          </Panel>
        ) : user ? (
          <Panel
            className="lg:col-span-6"
            title={t('discordProfileTitle')}
            bodyClassName="space-y-4"
          >
            <Card
              padding="sm"
              className="flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#131922]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <UserAvatar
                  avatarUrl={user.avatarUrl}
                  name={displayName}
                  color={color}
                  size="lg"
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
            </Card>

            <form onSubmit={handleSaveColor} className="space-y-4">
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('defaultColorLabel')}
                </span>
                <ColorPicker
                  value={color}
                  onChange={(next) => {
                    setColor(next);
                    setColorErrorMsg(null);
                  }}
                  disabledColors={takenColors}
                />
              </div>

              {savedBanner ? (
                <Alert kind="success" title={t('savedToast')} />
              ) : null}
              {colorErrorMsg ? (
                <Alert kind="error">{colorErrorMsg}</Alert>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                block
                busy={savingColor}
                disabled={isSelectedColorTaken}
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>{t('saveBtn')}</span>
              </Button>
            </form>
          </Panel>
        ) : null}
      </div>

      {user ? (
        <>
          <PersonalCalendar
            refreshKey={scheduleRefreshKey}
            onScheduleChanged={bumpScheduleRefresh}
          />
          <AccountBusyBlocksPanel
            refreshKey={scheduleRefreshKey}
            onChanged={bumpScheduleRefresh}
          />
          <AccountRoutinesPanel
            refreshKey={scheduleRefreshKey}
            onChanged={bumpScheduleRefresh}
          />
        </>
      ) : null}

      {user ? (
        <Panel
          title={t('connectedServersTitle')}
          action={<Badge tone="neutral">{guilds.length}</Badge>}
        >
          {guilds.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {t('noConnectedServers')}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {guilds.map((guild) => {
                const iconUrl = guild.icon
                  ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png`
                  : null;
                return (
                  <Card
                    key={guild.id}
                    padding="sm"
                    className="flex items-center gap-3 bg-slate-50/70 dark:bg-[#131922]"
                  >
                    <UserAvatar
                      avatarUrl={iconUrl}
                      name={guild.name}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {guild.name}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <Server className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{guild.id}</span>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </Panel>
      ) : null}

      {user && devAuthEnabled ? (
        <Panel
          title={t('devPersonaSwitcherTitle')}
          subtitle={t('devPersonaSwitcherDesc')}
          action={
            <Badge tone="warning">
              <Wrench className="h-3 w-3" aria-hidden="true" />
              <span>Dev</span>
            </Badge>
          }
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <Button
              variant={user.id === 'dev-host-1' ? 'primary' : 'secondary'}
              busy={switchingPersona === 'host'}
              disabled={switchingPersona !== null}
              onClick={() => handleSwitchPersona('host')}
            >
              {t('signInAsHost')}
            </Button>
            <Button
              variant={user.id === 'dev-member-1' ? 'primary' : 'secondary'}
              busy={switchingPersona === 'member1'}
              disabled={switchingPersona !== null}
              onClick={() => handleSwitchPersona('member1')}
            >
              {t('signInAsMember1')}
            </Button>
            <Button
              variant={user.id === 'dev-member-2' ? 'primary' : 'secondary'}
              busy={switchingPersona === 'member2'}
              disabled={switchingPersona !== null}
              onClick={() => handleSwitchPersona('member2')}
            >
              {t('signInAsMember2')}
            </Button>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

export default function AccountPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-5">
          <Skeleton className="h-12 w-48" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Skeleton className="h-48 lg:col-span-6" />
            <Skeleton className="h-48 lg:col-span-6" />
          </div>
        </div>
      }
    >
      <AccountContent />
    </Suspense>
  );
}
