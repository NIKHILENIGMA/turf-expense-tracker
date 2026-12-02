import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PublicSessionSkeleton } from '@/components/public/public-session-skeleton';
import { PublicSessionView } from '@/components/public/public-session-view';
import { PublicSlugParamSchema } from '@/contracts/public-session';
import { formatInr } from '@/domain/money';
import { DomainError } from '@/server/errors';
import { publicSessionService } from '@/server/services/public-session.service';

type PublicSessionPageProps = {
  params: Promise<{ slug: string }>;
};

async function loadPublicSessionOrNull(rawSlug: string) {
  const parsed = PublicSlugParamSchema.safeParse(rawSlug);
  if (!parsed.success) {
    return null;
  }

  try {
    return await publicSessionService.getPublicSessionBySlug(parsed.data);
  } catch (error) {
    if (error instanceof DomainError && error.statusCode === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * Generates WhatsApp/OpenGraph link preview metadata for `/s/[slug]` using only
 * redacted public fields (never exposing player phone numbers or organizer email).
 */
export async function generateMetadata({ params }: PublicSessionPageProps): Promise<Metadata> {
  const { slug } = await params;

  try {
    const session = await loadPublicSessionOrNull(slug);
    if (!session) {
      return {
        title: 'Session Not Found — Turf Tracker',
        description: 'This turf session link was not found or has not been published yet.',
        robots: { index: false, follow: false },
      };
    }

    const title = `${session.title} · ${session.groupName} | Turf Tracker`;
    const description = `Total ${formatInr(session.totalPaise)} split across ${session.recovery.totalAttendeeCount} players (${session.recovery.confirmedPercent}% confirmed). Tap to view your share and pay via UPI.`;

    return {
      title,
      description,
      robots: { index: false, follow: false },
      openGraph: {
        title,
        description,
        type: 'website',
      },
    };
  } catch {
    return {
      title: 'Turf Session Split — Turf Tracker',
      description: 'View your turf session expense split and pay via UPI.',
      robots: { index: false, follow: false },
    };
  }
}

async function PublicSessionContent({ params }: PublicSessionPageProps) {
  const { slug } = await params;
  const session = await loadPublicSessionOrNull(slug);

  if (!session) {
    notFound();
  }

  return <PublicSessionView initialData={session} />;
}

/**
 * Public unauthenticated session page (`/s/[slug]`) compatible with Next.js 16
 * `cacheComponents: true` via `<Suspense>` boundary streaming.
 */
export default function PublicSessionPage({ params }: PublicSessionPageProps) {
  return (
    <Suspense fallback={<PublicSessionSkeleton />}>
      <PublicSessionContent params={params} />
    </Suspense>
  );
}
