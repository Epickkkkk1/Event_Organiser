import type { Metadata } from 'next';
import { AppPreferencesProvider } from '@/components/AppPreferencesProvider';
import { AppShell } from '@/components/AppShell';
import { AuthProvider } from '@/components/AuthProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'SyncSlot — Event Organiser',
  description:
    'Plan group events with Discord sign-in, manage weekly routines, and reach consensus on dates and times that work for everyone.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <AppPreferencesProvider>
          <AuthProvider>
            <AppShell>{children}</AppShell>
          </AuthProvider>
        </AppPreferencesProvider>
      </body>
    </html>
  );
}
