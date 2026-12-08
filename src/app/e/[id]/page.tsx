import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ComponentType } from 'react';
import { EventWorkspace } from '@/components/EventWorkspace';
import { formatDateSpan } from '@/lib/dates';
import { getSessionFromCookies } from '@/lib/server/auth';
import {
  getAuthorizedEvent,
  getSanitizedEvent,
  ServiceError,
} from '@/lib/server/eventService';
import type { EventResponseDTO } from '@/lib/types';

export const dynamic = 'force-dynamic';

type InitialErrorCode = 'UNAUTHENTICATED' | 'GUILD_RESTRICTED' | 'NOT_FOUND' | null;

const Workspace = EventWorkspace as unknown as ComponentType<{
  eventId: string;
  initialData: EventResponseDTO | null;
  initialErrorCode?: InitialErrorCode;
}>;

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
    <Workspace
      eventId={id}
      initialData={initialData}
      initialErrorCode={initialErrorCode}
    />
  );
}
