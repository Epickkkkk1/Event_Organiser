import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isDiscordActivityHostname } from '@/lib/discordActivity';

let cachedBrowserClient: SupabaseClient | null = null;
let cachedKey = '';

export function getBrowserSupabaseClient(): SupabaseClient | null {
  let url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )?.trim();
  if (!url || !publishableKey) return null;

  if (typeof window !== 'undefined' && isDiscordActivityHostname()) {
    const proxyPath = process.env.NEXT_PUBLIC_SUPABASE_ACTIVITY_PROXY_PATH?.trim();
    if (!proxyPath) {
      return null;
    }
    const cleanPath = proxyPath.startsWith('/') ? proxyPath : `/${proxyPath}`;
    url = `${window.location.origin}${cleanPath}`;
  }

  const key = `${url}|${publishableKey}`;
  if (cachedBrowserClient && cachedKey === key) {
    return cachedBrowserClient;
  }

  cachedBrowserClient = createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedKey = key;
  return cachedBrowserClient;
}
