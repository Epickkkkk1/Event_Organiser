import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EventWorkspace } from '@/components/EventWorkspace';
import { formatDateSpan, formatMinutes } from '@/lib/dates';
import { getSessionFromCookies } from '@/lib/server/auth';
import {
  getAuthorizedEvent,
  getSanitizedEvent,
  ServiceError,
} from '@/lib/server/eventService';
import type { EventResponseDTO } from '@/lib/types';

export const dynamic = 'force-dynamic';

type InitialErrorCode = 'UNAUTHENTICATED' | 'GUILD_RESTRICTED' | 'NOT_FOUND' | null;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const data = await getSanitizedEvent(id);
  if (!data) {
    return { title: 'Event Not Found — SyncSlot' };
  }
  if (data.event.restrictToGuild) {
    return {
      title: 'Server Event — SyncSlot',
      description: 'Sign in with Discord to view this server-restricted event.',
      openGraph: {
        title: 'Server Event — SyncSlot',
        description: 'Sign in with Discord to view this server-restricted event.',
        siteName: 'SyncSlot',
        type: 'website',
      },
    };
  }
  const respondedCount = data.participants.filter((p) => p.status === 'responded').length;
  const totalCount = data.participants.length;
  const progressText = `${respondedCount}/${totalCount} responded`;
  const modeLabel = data.event.mode === 'dateOnly' ? 'Date poll' : 'Time-slot poll';
  const dateRange = formatDateSpan(data.event.searchStart, data.event.searchEnd, 'en', true);
  const windowText =
    data.event.mode === 'timeSlot'
      ? `${dateRange} (${formatMinutes(data.event.dayStartMin)}–${formatMinutes(data.event.dayEndMin)})`
      : dateRange;

  let statusText = 'Polling';
  let ogTitle = `${data.event.title} (Polling)`;

  if (data.event.status === 'confirmed' && data.event.confirmed) {
    const confirmedSpan = formatDateSpan(
      data.event.confirmed.dateStart,
      data.event.confirmed.dateEnd,
      'en',
      true
    );
    const confirmedWhen =
      data.event.confirmed.startMin !== null && data.event.confirmed.endMin !== null
        ? `${confirmedSpan} ${formatMinutes(data.event.confirmed.startMin)}–${formatMinutes(data.event.confirmed.endMin)}`
        : confirmedSpan;
    statusText = `Confirmed: ${confirmedWhen}`;
    ogTitle = `${data.event.title} (Confirmed · ${confirmedWhen})`;
  }

  const desc = [
    `Hosted by ${data.event.hostName}`,
    `${modeLabel}: ${windowText}`,
    statusText,
    progressText,
    data.event.location || null,
    data.event.description || null,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    title: `${data.event.title} — SyncSlot`,
    description: desc,
    openGraph: {
      title: ogTitle,
      description: desc,
      siteName: 'SyncSlot',
      type: 'website',
    },
  };
}

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSessionFromCookies();

  let initialData: EventResponseDTO | null = null;
  let initialErrorCode: InitialErrorCode = null;

  try {
    initialData = await getAuthorizedEvent(id, { session });
  } catch (err) {
    if (err instanceof ServiceError) {
      if (err.code === 'EVENT_NOT_FOUND') {
        notFound();
      }
      if (err.code === 'UNAUTHENTICATED') {
        initialErrorCode = 'UNAUTHENTICATED';
      } else if (err.code === 'GUILD_RESTRICTED') {
        initialErrorCode = 'GUILD_RESTRICTED';
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  return (
    <EventWorkspace
      eventId={id}
      initialData={initialData}
      initialErrorCode={initialErrorCode}
    />
  );
}
