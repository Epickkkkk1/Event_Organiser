import type { Metadata } from 'next';
import { PageHeader, Panel } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Terms of Service — SyncSlot',
  description: 'Terms governing use of SyncSlot Event Organiser and its Discord integration.',
};

export default function TermsOfServicePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        back={{ href: '/', label: 'Back to Events' }}
        title="Terms of Service"
        subtitle="Effective December 2026 · SyncSlot Event Organiser"
      />

      <Panel bodyClassName="space-y-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            1. Acceptance of Terms
          </h2>
          <p>
            By accessing or using SyncSlot via the web application, Slash Commands, or Discord
            Activity, you agree to these Terms of Service and confirm that your use complies with
            Discord&apos;s Terms of Service and Community Guidelines.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            2. Acceptable Use
          </h2>
          <p>
            SyncSlot is intended for coordinating group schedules and events within friend groups
            and Discord communities. You agree not to abuse API endpoints, attempt unauthorized
            access to other servers&apos; events, or submit unlawful or harmful content in event
            descriptions or labels.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            3. Service Availability & Source of Truth
          </h2>
          <p>
            SyncSlot is provided &ldquo;as is&rdquo; without uptime warranties. Hosts remain
            responsible for confirming final event details and permissions when publishing to Discord
            channels or Scheduled Events.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            4. Changes to These Terms
          </h2>
          <p>
            We may update these Terms from time to time as new SyncSlot features are released.
            Continued use after updates indicates acceptance of the revised Terms.
          </p>
        </section>
      </Panel>
    </div>
  );
}
