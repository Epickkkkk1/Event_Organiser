'use client';

import { Check, Globe, Moon, Sun, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { ColorPicker } from '@/components/ColorPicker';
import {
  Alert,
  Badge,
  Button,
  Card,
  PageHeader,
  Panel,
  cx,
} from '@/components/ui';
import { PRESET_COLORS } from '@/lib/colors';
import { loadStoredProfile, saveStoredProfile } from '@/lib/localProfile';

export default function AccountPage() {
  const { lang, theme, setLang, setTheme, t } = useAppPreferences();
  const [displayName, setDisplayName] = useState('');
  const [color, setColor] = useState<string>(PRESET_COLORS[0]);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    const profile = loadStoredProfile();
    if (profile.name) setDisplayName(profile.name);
    if (profile.color) setColor(profile.color);
  }, []);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    saveStoredProfile({
      name: displayName.trim(),
      color,
      lang,
      theme,
    });
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 2600);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: '/', label: t('backToEvents') }}
        title={t('accountPageTitle')}
        subtitle={t('accountPageDesc')}
      />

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
                <Moon className="h-4 w-4 text-brand-700 dark:text-teal-400" aria-hidden="true" />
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
                <Globe className="h-4 w-4 text-brand-700 dark:text-teal-400" aria-hidden="true" />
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
                <Globe className="h-4 w-4 text-brand-700 dark:text-teal-400" aria-hidden="true" />
                <span>繁體中文</span>
              </button>
            </div>
          </div>
        </Panel>

        <Panel
          className="lg:col-span-6"
          title={t('profileSectionTitle')}
          bodyClassName="space-y-4"
        >
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <Card
              padding="sm"
              className="flex items-center gap-3 bg-slate-50/70 dark:bg-[#131922]"
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white font-semibold text-sm shadow-xs"
                style={{ backgroundColor: color }}
              >
                {displayName.trim() ? (
                  displayName.trim().slice(0, 1).toUpperCase()
                ) : (
                  <User className="h-5 w-5" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {displayName.trim() || t('displayNamePlaceholder')}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {t('defaultColorLabel')}: {color}
                </div>
              </div>
            </Card>

            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('defaultNameLabel')}
              </span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('displayNamePlaceholder')}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none dark:border-[#2c384a] dark:bg-[#131922] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-500"
              />
            </label>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('defaultColorLabel')}
              </span>
              <ColorPicker value={color} onChange={setColor} />
            </div>

            {savedBanner ? (
              <Alert kind="success" title={t('savedToast')} />
            ) : null}

            <Button type="submit" variant="primary" block>
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{t('saveBtn')}</span>
            </Button>
          </form>
        </Panel>
      </div>

      <Panel
        title={t('discordComingSoon')}
        action={<Badge tone="brand">{t('comingSoonBadge')}</Badge>}
      >
        <Alert
          kind="info"
          title={
            lang === 'zh'
              ? 'Discord 登入功能將於 Milestone 2 推出'
              : 'Discord Sign-In coming in Milestone 2'
          }
        >
          {t('discordComingSoonDesc')}
        </Alert>
      </Panel>
    </div>
  );
}
