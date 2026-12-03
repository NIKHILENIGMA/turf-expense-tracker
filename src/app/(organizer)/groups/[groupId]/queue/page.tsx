'use client';

import { ArrowLeft, ClipboardCheck } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { VerificationQueueList } from '@/components/organizer/verification-queue-list';
import { useGroupsQuery } from '@/lib/queries/groups';

export default function GroupVerificationQueuePage() {
  const params = useParams<{ groupId: string }>();
  const groupId = params.groupId ?? '';

  const groupsQuery = useGroupsQuery();
  const activeGroup = groupsQuery.data?.find((group) => group.id === groupId);

  return (
    <div className="space-y-6 pb-8">
      <div className="space-y-2">
        <Link
          href={`/groups/${groupId}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to {activeGroup?.name ?? 'Group'}</span>
        </Link>

        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <ClipboardCheck className="size-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Verification Queue
            </h1>
            <p className="text-xs text-muted-foreground">
              Review player &ldquo;I&apos;ve Paid&rdquo; claims against your UPI app and approve in
              one tap.
            </p>
          </div>
        </div>
      </div>

      <VerificationQueueList groupId={groupId} />
    </div>
  );
}
