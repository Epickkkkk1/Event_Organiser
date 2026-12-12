'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarDays,
  CalendarPlus,
  Globe,
  Moon,
  Sun,
  User,
} from 'lucide-react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { useAuth } from '@/components/AuthProvider';
import { DiscordLogo } from '@/components/SignInGate';
import { UserAvatar } from '@/components/UserAvatar';
import { SHELL_WIDTH, Skeleton, cx } from '@/components/ui';

interface NavItem {
  href: string;
  labelKey: string;
  icon: typeof CalendarDays;
  isActive: (pathname: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: '/',
    labelKey: 'navEvents',
    icon: CalendarDays,
    isActive: (p) => p === '/' || p.startsWith('/e/'),
  },
  {
    href: '/new',
    labelKey: 'navNewEvent',
    icon: CalendarPlus,
    isActive: (p) => p === '/new' || p.startsWith('/new/'),
  },
  {
    href: '/account',
    labelKey: 'navAccount',
    icon: User,
    isActive: (p) => p === '/account' || p.startsWith('/account/'),
  },
];

function SyncSlotMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="h-7 w-7 shrink-0"
    >
      <rect width="28" height="28" rx="8" className="fill-brand-700 dark:fill-teal-600" />
      <rect
        x="6.5"
        y="7.5"
        width="15"
        height="13.5"
        rx="2.5"
        stroke="white"
        strokeWidth="1.75"
      />
      <path
        d="M10 5.5V8.5M18 5.5V8.5M6.5 11.5H21.5"
        stroke="white"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M10.5 16L13 18.25L17.75 13.75"
        stroke="#ccfbf1"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/';
  const { theme, t, toggleLang, toggleTheme } = useAppPreferences();
  const { user, loading: authLoading } = useAuth();
  const displayName = user?.globalName || user?.username || '';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--background)] text-[var(--foreground)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-brand-700 focus:px-3.5 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        {t('skipToContent')}
      </a>

      <header className="sticky top-0 z-40 h-14 md:h-16 bg-white border-b border-slate-200 dark:bg-[#11161f] dark:border-[#242e3d]">
        <div
          className={cx(
            SHELL_WIDTH,
            'flex h-full items-center justify-between gap-3'
          )}
        >
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 rounded-lg py-1 pr-1 text-slate-900 dark:text-slate-100 shrink-0"
            >
              <SyncSlotMark />
              <span className="text-base sm:text-lg font-bold tracking-tight">
                {t('appName')}
              </span>
            </Link>

            <nav
              aria-label="Primary"
              className="hidden md:flex items-center gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const active = item.isActive(pathname);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
                      active
                        ? 'bg-brand-50 text-brand-700 font-semibold dark:bg-teal-950/60 dark:text-teal-300'
                        : 'font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#1d2634] dark:hover:text-white'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t(item.labelKey)}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLang}
              title={t('langToggleTitle')}
              aria-label={t('langToggleTitle')}
              className="tap md:min-h-[36px] md:min-w-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 active:bg-slate-100 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-200 dark:hover:bg-[#1d2634] transition-colors cursor-pointer"
            >
              <Globe className="h-4 w-4 shrink-0 text-brand-700 dark:text-teal-400" aria-hidden="true" />
              <span>{t('langToggleTarget')}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? t('themeToggleLight') : t('themeToggleDark')
              }
              title={
                theme === 'dark' ? t('themeToggleLight') : t('themeToggleDark')
              }
              className="tap md:min-h-[36px] md:min-w-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 active:bg-slate-100 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-200 dark:hover:bg-[#1d2634] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('themeToggleLight')}</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('themeToggleDark')}</span>
                </>
              )}
            </button>

            {authLoading ? (
              <Skeleton className="hidden sm:block h-9 w-24 rounded-lg" />
            ) : user ? (
              <Link
                href="/account"
                title={displayName}
                className="tap md:min-h-[36px] md:min-w-0 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 hover:border-brand-600 hover:bg-brand-50/60 dark:border-[#2c384a] dark:bg-[#161d27] dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-[#1d2634] transition-colors"
              >
                <UserAvatar
                  avatarUrl={user.avatarUrl}
                  name={displayName}
                  color={user.defaultColor}
                  size="xs"
                />
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {displayName}
                </span>
              </Link>
            ) : (
              <a
                href={`/api/auth/discord?next=${encodeURIComponent(pathname)}`}
                className="tap md:min-h-[36px] md:min-w-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#5865F2] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4752C4] active:bg-[#3C45A5] transition-colors"
              >
                <DiscordLogo className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('signInWithDiscord')}</span>
                <span className="sm:hidden">{t('signInCompactBtn')}</span>
              </a>
            )}
          </div>
        </div>
      </header>

      <main id="main" className={cx(SHELL_WIDTH, 'flex-1 py-5 md:py-6')}>
        {children}
      </main>

      <footer
        className={cx(
          SHELL_WIDTH,
          'py-4 pb-24 md:pb-6 border-t border-slate-200/70 dark:border-[#242e3d]/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400'
        )}
      >
        <span>SyncSlot</span>
        <div className="flex items-center gap-4">
          <Link
            href="/privacy"
            className="hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
          >
            {t('privacyPolicyLink')}
          </Link>
          <Link
            href="/terms"
            className="hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
          >
            {t('termsOfServiceLink')}
          </Link>
        </div>
      </footer>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-sm dark:border-[#242e3d] dark:bg-[#11161f]/95 md:hidden pb-safe"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 gap-1 px-2 pt-1">
          {NAV_ITEMS.map((item) => {
            const active = item.isActive(pathname);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'tap flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] leading-tight transition-colors',
                  active
                    ? 'text-brand-700 font-semibold dark:text-teal-400'
                    : 'font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-full">{t(item.labelKey)}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
