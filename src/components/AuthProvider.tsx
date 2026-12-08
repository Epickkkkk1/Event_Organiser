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
import type { AuthMeDTO, DiscordGuildSummary, UserDTO } from '@/lib/types';

export type DevPersona = 'host' | 'member1' | 'member2';

export interface AuthContextValue {
  user: UserDTO | null;
  guilds: DiscordGuildSummary[];
  loading: boolean;
  discordConfigured: boolean;
  devAuthEnabled: boolean;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  devLogin: (persona: DevPersona, customName?: string) => Promise<boolean>;
  updateDefaultColor: (color: string) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [guilds, setGuilds] = useState<DiscordGuildSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [discordConfigured, setDiscordConfigured] = useState(false);
  const [devAuthEnabled, setDevAuthEnabled] = useState(false);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        setUser(null);
        setGuilds([]);
        return;
      }
      const data = (await res.json()) as AuthMeDTO;
      setUser(data.user ?? null);
      setGuilds(Array.isArray(data.guilds) ? data.guilds : []);
      setDiscordConfigured(Boolean(data.discordConfigured));
      setDevAuthEnabled(Boolean(data.devAuthEnabled));
    } catch {
      setUser(null);
      setGuilds([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      setUser(null);
      setGuilds([]);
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

  const updateDefaultColor = useCallback(async (color: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ defaultColor: color }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { user?: UserDTO };
      if (data.user) setUser(data.user);
      return true;
    } catch {
      return false;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      guilds,
      loading,
      discordConfigured,
      devAuthEnabled,
      refreshAuth,
      logout,
      devLogin,
      updateDefaultColor,
    }),
    [
      user,
      guilds,
      loading,
      discordConfigured,
      devAuthEnabled,
      refreshAuth,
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
