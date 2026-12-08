import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EventWorkspace } from '@/components/EventWorkspace';
import { formatDateSpan } from '@/lib/dates';
import { getSanitizedEvent } from '@/lib/server/eventService';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const data = await getSanitizedEvent(id);
  if (!data) {
    return { title: 'Event Not Found — SyncSlot' };
  }
  const dateRange = formatDateSpan(data.event.searchStart, data.event.searchEnd, 'en', true);
  const desc = [
    `Hosted by ${data.event.hostName}`,
    dateRange,
    data.event.location || null,
    data.event.description || null,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    title: `${data.event.title} — SyncSlot`,
    description: desc,
    openGraph: {
      title: `${data.event.title} (${data.event.status === 'confirmed' ? 'Confirmed' : 'Polling'})`,
      description: desc,
      siteName: 'SyncSlot',
      type: 'website',
    },
  };
}

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const initialData = await getSanitizedEvent(id);
  if (!initialData) {
    notFound();
  }
  return <EventWorkspace eventId={id} initialData={initialData} />;
}
