import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { ApprovePaymentInputSchema } from '@/contracts/payments';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson } from '@/server/http';
import { paymentLedgerService } from '@/server/services/payment-ledger.service';

const PaymentParamsSchema = z.object({
  paymentId: z.uuid('Invalid payment ID'),
});

type PaymentRouteContext = {
  params: Promise<{ paymentId: string }>;
};

async function parseOptionalJsonBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const rawText = await request.text();
  const parsed: unknown = rawText.trim().length === 0 ? {} : JSON.parse(rawText);
  return schema.parse(parsed);
}

/**
 * `POST /api/v1/payments/:paymentId/approve` — Transactionally approves a pending
 * payment claim (with optional edited `amountPaise`), records allocations, updates
 * share status, and auto-settles the session once all shares are settled.
 */
export async function POST(request: Request, context: PaymentRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { paymentId } = PaymentParamsSchema.parse(await context.params);
    const input = await parseOptionalJsonBody(request, ApprovePaymentInputSchema);
    const result = await paymentLedgerService.approvePayment(organizer.user.id, paymentId, input);
    const response = okJson(result, SUCCESS.statusCode);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
