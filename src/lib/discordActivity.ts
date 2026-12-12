'use client';

import type { DiscordSDK } from '@discord/embedded-app-sdk';
import type { DiscordGuildSummary, UserDTO } from '@/lib/types';

const ACTIVITY_MODE_KEY = 'syncslot_activity_mode';
const ACTIVITY_TOKEN_KEY = 'syncslot_activity_token';

export interface ActivityAuthResult {
  user: UserDTO | null;
  guilds: DiscordGuildSummary[];
  takenColors: string[];
}

let fetchInterceptorInstalled = false;
let sdkInstance: DiscordSDK | null = null;
let sdkReady = false;
let authInFlight: Promise<ActivityAuthResult> | null = null;

export function isDiscordActivityHostname(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('.discordsays.com');
}

export function isDiscordActivityContext(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.sessionStorage.getItem(ACTIVITY_MODE_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore sessionStorage restrictions
  }

  const params = new URLSearchParams(window.location.search);
  const detected =
    isDiscordActivityHostname() ||
    (params.has('frame_id') && params.has('instance_id'));

  if (detected) {
    try {
      window.sessionStorage.setItem(ACTIVITY_MODE_KEY, '1');
    } catch {
      // ignore sessionStorage restrictions
    }
  }
  return detected;
}

export function getActivitySessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(ACTIVITY_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setActivitySessionToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(ACTIVITY_MODE_KEY, '1');
    window.sessionStorage.setItem(ACTIVITY_TOKEN_KEY, token);
  } catch {
    // ignore sessionStorage restrictions
  }
}

export function clearActivitySessionToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ACTIVITY_TOKEN_KEY);
  } catch {
    // ignore sessionStorage restrictions
  }
}

export function installActivityFetchInterceptor(): void {
  if (typeof window === 'undefined') return;
  if (fetchInterceptorInstalled || !isDiscordActivityContext()) return;
  fetchInterceptorInstalled = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const token = getActivitySessionToken();
    if (!token) {
      return originalFetch(input, init);
    }

    let resolvedUrl: URL | null = null;
    try {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;
      resolvedUrl = new URL(rawUrl, window.location.origin);
    } catch {
      resolvedUrl = null;
    }

    if (
      !resolvedUrl ||
      resolvedUrl.origin !== window.location.origin ||
      !resolvedUrl.pathname.startsWith('/api/')
    ) {
      return originalFetch(input, init);
    }

    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    if (!headers.has('authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    if (input instanceof Request) {
      return originalFetch(new Request(input, { ...init, headers }));
    }
    return originalFetch(input, { ...init, headers });
  };
}

export async function authenticateDiscordActivity(
  clientId: string
): Promise<ActivityAuthResult> {
  if (typeof window === 'undefined') {
    throw new Error('Discord Activity authentication only runs in the browser');
  }
  if (!clientId) {
    throw new Error('Missing Discord Client ID for Activity authentication');
  }

  installActivityFetchInterceptor();

  if (authInFlight) {
    return authInFlight;
  }

  authInFlight = (async () => {
    const { DiscordSDK: DiscordSDKClass, patchUrlMappings } = await import(
      '@discord/embedded-app-sdk'
    );

    const mappings: Array<{ prefix: string; target: string }> = [];
    const sbProxy = process.env.NEXT_PUBLIC_SUPABASE_ACTIVITY_PROXY_PATH?.trim();
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    if (sbProxy && sbUrl) {
      try {
        const sbHost = new URL(sbUrl).host;
        if (sbHost) mappings.push({ prefix: sbProxy, target: sbHost });
      } catch {
        // ignore invalid Supabase URL
      }
    }
    const cdnProxy = process.env.NEXT_PUBLIC_DISCORD_CDN_PROXY_PATH?.trim();
    if (cdnProxy) {
      mappings.push({ prefix: cdnProxy, target: 'cdn.discordapp.com' });
    }
    if (mappings.length > 0 && isDiscordActivityHostname()) {
      patchUrlMappings(mappings);
    }

    if (!sdkInstance) {
      sdkInstance = new DiscordSDKClass(clientId);
    }
    if (!sdkReady) {
      await sdkInstance.ready();
      sdkReady = true;
    }

    const { code } = await sdkInstance.commands.authorize({
      client_id: clientId,
      response_type: 'code',
      state: '',
      prompt: 'none',
      scope: ['identify', 'guilds'],
    });

    const exchangeRes = await fetch('/api/auth/discord/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ code }),
    });

    const data = (await exchangeRes.json().catch(() => null)) as {
      accessToken?: string;
      sessionToken?: string;
      user?: UserDTO | null;
      guilds?: DiscordGuildSummary[];
      takenColors?: string[];
      message?: string;
    } | null;

    if (!exchangeRes.ok || !data?.accessToken || !data?.sessionToken) {
      throw new Error(data?.message || 'Could not authenticate Discord Activity session');
    }

    setActivitySessionToken(data.sessionToken);
    installActivityFetchInterceptor();

    await sdkInstance.commands.authenticate({
      access_token: data.accessToken,
    });

    return {
      user: data.user ?? null,
      guilds: Array.isArray(data.guilds) ? data.guilds : [],
      takenColors: Array.isArray(data.takenColors) ? data.takenColors : [],
    };
  })().finally(() => {
    authInFlight = null;
  });

  return authInFlight;
}

export function resolveActivityAvatarUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const cdnProxy = process.env.NEXT_PUBLIC_DISCORD_CDN_PROXY_PATH?.trim();
  if (
    cdnProxy &&
    typeof window !== 'undefined' &&
    isDiscordActivityHostname() &&
    url.startsWith('https://cdn.discordapp.com/')
  ) {
    const cleanProxy = cdnProxy.startsWith('/') ? cdnProxy.replace(/\/+$/, '') : `/${cdnProxy.replace(/\/+$/, '')}`;
    return `${cleanProxy}${url.slice('https://cdn.discordapp.com'.length)}`;
  }
  return url;
}

export async function openExternalInDiscordOrBrowser(url: string): Promise<void> {
  if (typeof window === 'undefined') return;
  if (sdkInstance && sdkReady && isDiscordActivityContext()) {
    try {
      await sdkInstance.commands.openExternalLink({ url });
      return;
    } catch {
      // fall through to browser fallback
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
