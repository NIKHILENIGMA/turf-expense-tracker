'use client';

import { useParams } from 'next/navigation';
import { PlayerLedgerView } from '@/components/organizer/player-ledger-view';

export default function PlayerLedgerPage() {
  const params = useParams<{ playerId: string }>();
  const playerId = params.playerId ?? '';

  return <PlayerLedgerView playerId={playerId} />;
}
