import { z } from 'zod';
import { CREATED, SUCCESS } from '@/constants/errors';
import { RecordDirectPaymentInputSchema } from '@/contracts/payments';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { paymentLedgerService } from '@/server/services/payment-ledger.service';

const PlayerPaymentParamsSchema = z.object({
  playerId: z.uuid('Invalid player ID'),
});

type PlayerPaymentRouteContext = {
  params: Promise<{ playerId: string }>;
};

/**
 * `POST /api/v1/players/:playerId/payments` — Records an organizer-verified direct
 * cash or UPI payment with an editable `receivedAt` timestamp (idempotent by key).
 */
export async function POST(request: Request, context: PlayerPaymentRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { playerId } = PlayerPaymentParamsSchema.parse(await context.params);
    const input = await parseJsonBody(request, RecordDirectPaymentInputSchema);
    const result = await paymentLedgerService.recordDirectPayment(
      organizer.user.id,
      playerId,
      input,
    );
    const response = okJson(result, result.created ? CREATED.statusCode : SUCCESS.statusCode);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
