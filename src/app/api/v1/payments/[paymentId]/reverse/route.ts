import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { ReversePaymentInputSchema } from '@/contracts/payments';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { paymentLedgerService } from '@/server/services/payment-ledger.service';

const PaymentParamsSchema = z.object({
  paymentId: z.uuid('Invalid payment ID'),
});

type PaymentRouteContext = {
  params: Promise<{ paymentId: string }>;
};

/**
 * `POST /api/v1/payments/:paymentId/reverse` — Transactionally reverses an approved
 * non-reversal payment via compensating `REVERSAL` rows without hard-deleting history.
 */
export async function POST(request: Request, context: PaymentRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { paymentId } = PaymentParamsSchema.parse(await context.params);
    const input = await parseJsonBody(request, ReversePaymentInputSchema);
    const result = await paymentLedgerService.reversePayment(organizer.user.id, paymentId, input);
    const response = okJson(result, SUCCESS.statusCode);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
