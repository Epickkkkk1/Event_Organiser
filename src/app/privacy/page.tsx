import type { Metadata } from 'next';
import { PageHeader, Panel } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Privacy Policy — SyncSlot',
  description: 'How SyncSlot collects, uses, and protects your Discord profile and scheduling data.',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        back={{ href: '/', label: 'Back to Events' }}
        title="Privacy Policy"
        subtitle="Effective December 2026 · SyncSlot Event Organiser"
      />

      <Panel bodyClassName="space-y-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            1. Information We Collect
          </h2>
          <p>
            When you sign in to SyncSlot using Discord OAuth2 or the SyncSlot Discord Activity, we
            receive only the information authorized by the <code>identify</code> and{' '}
            <code>guilds</code> scopes: your Discord user ID, username, display name, avatar URL,
            and the list of Discord servers (guilds) you belong to.
          </p>
          <p>
            We also store scheduling data you voluntarily enter in SyncSlot, including your chosen
            Account Color, weekly recurring routines, specific busy dates/time blocks, event
            participation records, and events you host.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            2. How We Use Your Data
          </h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Authenticate your session and verify access to server-restricted events.</li>
            <li>Display shared free/busy overlap windows to members of your event or server.</li>
            <li>
              Keep private routine and busy-block labels hidden from other participants unless you
              explicitly mark them public.
            </li>
            <li>
              Publish or update Discord channel announcements and Discord Scheduled Events when an
              event host explicitly links or confirms an event.
            </li>
          </ul>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            3. Storage & Third-Party Services
          </h2>
          <p>
            SyncSlot stores data in PostgreSQL hosted on Supabase (or a local SQLite database in
            self-hosted development) and serves the application over Vercel. SyncSlot does not sell
            your personal data or share it with advertisers.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            4. Data Retention & Deletion
          </h2>
          <p>
            Event hosts can delete any event they created at any time, which removes its participant
            and rule records. To request complete deletion of your SyncSlot user profile, routines,
            and busy blocks, contact your server administrator or SyncSlot operator.
          </p>
        </section>
      </Panel>
    </div>
  );
}
