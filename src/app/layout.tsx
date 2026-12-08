import type { Metadata } from 'next';
import { AppPreferencesProvider } from '@/components/AppPreferencesProvider';
import { AppShell } from '@/components/AppShell';
import './globals.css';

export const metadata: Metadata = {
  title: 'SyncSlot — Event Organiser',
  description:
    'Plan group events, manage weekly routines, and reach consensus on dates and times that work for everyone — zero signups required.',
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
          <AppShell>{children}</AppShell>
        </AppPreferencesProvider>
      </body>
    </html>
  );
}
