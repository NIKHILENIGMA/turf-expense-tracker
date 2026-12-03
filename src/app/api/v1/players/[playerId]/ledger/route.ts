import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson } from '@/server/http';
import { paymentLedgerService } from '@/server/services/payment-ledger.service';

const PlayerLedgerParamsSchema = z.object({
  playerId: z.uuid('Invalid player ID'),
});

type PlayerLedgerRouteContext = {
  params: Promise<{ playerId: string }>;
};

/**
 * `GET /api/v1/players/:playerId/ledger` — Returns the organizer-owned player's
 * full financial ledger: summary totals, credit balance, session shares, payments
 * with allocation breakdowns, and credit wallet transactions.
 */
export async function GET(_request: Request, context: PlayerLedgerRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { playerId } = PlayerLedgerParamsSchema.parse(await context.params);
    const ledger = await paymentLedgerService.getPlayerLedger(organizer.user.id, playerId);
    const response = okJson(ledger, SUCCESS.statusCode);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
