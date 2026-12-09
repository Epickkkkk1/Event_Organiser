'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createTranslator } from '@/lib/i18n';
import { loadStoredProfile, saveStoredProfile } from '@/lib/localProfile';
import type { Lang, ThemeMode } from '@/lib/types';

export interface AppPreferencesContextValue {
  lang: Lang;
  theme: ThemeMode;
  t: (key: string, vars?: Record<string, string | number>) => string;
  toggleLang: () => void;
  toggleTheme: () => void;
  setLang: (lang: Lang) => void;
  setTheme: (theme: ThemeMode) => void;
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(
  null
);

export function AppPreferencesProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');
  const [theme, setThemeState] = useState<ThemeMode>('light');

  useEffect(() => {
    const profile = loadStoredProfile();
    if (profile.lang === 'en' || profile.lang === 'zh') {
      setLangState(profile.lang);
    }
    if (profile.theme === 'light' || profile.theme === 'dark') {
      setThemeState(profile.theme);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const setLang = useCallback((nextLang: Lang) => {
    setLangState(nextLang);
    saveStoredProfile({ lang: nextLang });
  }, []);

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    setThemeState(nextTheme);
    saveStoredProfile({ theme: nextTheme });
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: Lang = prev === 'en' ? 'zh' : 'en';
      saveStoredProfile({ lang: next });
      return next;
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      saveStoredProfile({ theme: next });
      return next;
    });
  }, []);

  const t = useMemo(() => createTranslator(lang), [lang]);

  const value = useMemo<AppPreferencesContextValue>(
    () => ({
      lang,
      theme,
      t,
      toggleLang,
      toggleTheme,
      setLang,
      setTheme,
    }),
    [lang, theme, t, toggleLang, toggleTheme, setLang, setTheme]
  );

  return (
    <AppPreferencesContext.Provider value={value}>
      {children}
    </AppPreferencesContext.Provider>
  );
}

export function useAppPreferences(): AppPreferencesContextValue {
  const ctx = useContext(AppPreferencesContext);
  if (!ctx) {
    throw new Error(
      'useAppPreferences must be used within an AppPreferencesProvider'
    );
  }
  return ctx;
}
