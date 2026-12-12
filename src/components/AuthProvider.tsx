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
import {
  authenticateDiscordActivity,
  clearActivitySessionToken,
  installActivityFetchInterceptor,
  isDiscordActivityContext,
} from '@/lib/discordActivity';
import type { AuthMeDTO, DiscordGuildSummary, UserDTO } from '@/lib/types';

export type DevPersona = 'host' | 'member1' | 'member2';

export interface UpdateColorResult {
  ok: boolean;
  errorCode?: string;
}

export interface AuthContextValue {
  user: UserDTO | null;
  guilds: DiscordGuildSummary[];
  takenColors: string[];
  discordClientId: string | null;
  isDiscordActivity: boolean;
  activityAuthError: string | null;
  loading: boolean;
  discordConfigured: boolean;
  devAuthEnabled: boolean;
  refreshAuth: () => Promise<void>;
  retryActivityAuth: () => Promise<void>;
  logout: () => Promise<void>;
  devLogin: (persona: DevPersona, customName?: string) => Promise<boolean>;
  updateDefaultColor: (color: string) => Promise<UpdateColorResult>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [guilds, setGuilds] = useState<DiscordGuildSummary[]>([]);
  const [takenColors, setTakenColors] = useState<string[]>([]);
  const [discordClientId, setDiscordClientId] = useState<string | null>(null);
  const [isDiscordActivity, setIsDiscordActivity] = useState(false);
  const [activityAuthError, setActivityAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [discordConfigured, setDiscordConfigured] = useState(false);
  const [devAuthEnabled, setDevAuthEnabled] = useState(false);

  const runActivitySignIn = useCallback(async (clientId: string) => {
    setActivityAuthError(null);
    try {
      const authRes = await authenticateDiscordActivity(clientId);
      setUser(authRes.user);
      setGuilds(authRes.guilds);
      setTakenColors(authRes.takenColors);
    } catch (err) {
      setActivityAuthError(
        err instanceof Error ? err.message : 'Discord Activity sign-in failed'
      );
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    const inActivity = isDiscordActivityContext();
    setIsDiscordActivity(inActivity);
    if (inActivity) {
      installActivityFetchInterceptor();
    }

    try {
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        setUser(null);
        setGuilds([]);
        setTakenColors([]);
        return;
      }
      const data = (await res.json()) as AuthMeDTO;
      const effectiveClientId =
        process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID?.trim() ||
        data.discordClientId ||
        null;
      setDiscordClientId(effectiveClientId);
      setDiscordConfigured(Boolean(data.discordConfigured));
      setDevAuthEnabled(Boolean(data.devAuthEnabled));

      if (data.user) {
        setUser(data.user);
        setGuilds(Array.isArray(data.guilds) ? data.guilds : []);
        setTakenColors(Array.isArray(data.takenColors) ? data.takenColors : []);
        setActivityAuthError(null);
      } else if (inActivity && effectiveClientId) {
        await runActivitySignIn(effectiveClientId);
      } else {
        setUser(null);
        setGuilds(Array.isArray(data.guilds) ? data.guilds : []);
        setTakenColors(Array.isArray(data.takenColors) ? data.takenColors : []);
      }
    } catch {
      setUser(null);
      setGuilds([]);
      setTakenColors([]);
    } finally {
      setLoading(false);
    }
  }, [runActivitySignIn]);

  const retryActivityAuth = useCallback(async () => {
    const effectiveClientId =
      process.env.NEXT_PUBLIC_DISCORD_CLIENT_ID?.trim() || discordClientId;
    if (!effectiveClientId) return;
    setLoading(true);
    await runActivitySignIn(effectiveClientId);
    setLoading(false);
  }, [discordClientId, runActivitySignIn]);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    clearActivitySessionToken();
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      setUser(null);
      setGuilds([]);
      setTakenColors([]);
      await refreshAuth();
    }
  }, [refreshAuth]);

  const devLogin = useCallback(
    async (persona: DevPersona, customName?: string): Promise<boolean> => {
      try {
        const res = await fetch('/api/auth/dev-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ persona, customName }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as {
          user?: UserDTO;
          guilds?: DiscordGuildSummary[];
        };
        if (data.user) setUser(data.user);
        if (Array.isArray(data.guilds)) setGuilds(data.guilds);
        await refreshAuth();
        return true;
      } catch {
        return false;
      }
    },
    [refreshAuth]
  );

  const updateDefaultColor = useCallback(
    async (color: string): Promise<UpdateColorResult> => {
      try {
        const res = await fetch('/api/auth/me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ defaultColor: color }),
        });
        const data = (await res.json().catch(() => null)) as {
          user?: UserDTO;
          takenColors?: string[];
          error?: string;
        } | null;
        if (!res.ok) {
          const errorCode = data?.error || (res.status === 409 ? 'COLOR_ALREADY_TAKEN' : undefined);
          if (res.status === 409 || errorCode === 'COLOR_ALREADY_TAKEN') {
            await refreshAuth();
          }
          return { ok: false, errorCode };
        }
        if (data?.user) setUser(data.user);
        if (Array.isArray(data?.takenColors)) setTakenColors(data.takenColors);
        return { ok: true };
      } catch {
        return { ok: false };
      }
    },
    [refreshAuth]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      guilds,
      takenColors,
      discordClientId,
      isDiscordActivity,
      activityAuthError,
      loading,
      discordConfigured,
      devAuthEnabled,
      refreshAuth,
      retryActivityAuth,
      logout,
      devLogin,
      updateDefaultColor,
    }),
    [
      user,
      guilds,
      takenColors,
      discordClientId,
      isDiscordActivity,
      activityAuthError,
      loading,
      discordConfigured,
      devAuthEnabled,
      refreshAuth,
      retryActivityAuth,
      logout,
      devLogin,
      updateDefaultColor,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
