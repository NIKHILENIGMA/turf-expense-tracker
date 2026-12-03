import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson } from '@/server/http';
import { paymentLedgerService } from '@/server/services/payment-ledger.service';

const GroupQueueParamsSchema = z.object({
  groupId: z.uuid('Invalid group ID'),
});

type GroupQueueRouteContext = {
  params: Promise<{ groupId: string }>;
};

/**
 * `GET /api/v1/groups/:groupId/queue` — Lists all `PENDING` payment claims for an
 * organizer-owned group along with each share's expected remaining net due.
 */
export async function GET(_request: Request, context: GroupQueueRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { groupId } = GroupQueueParamsSchema.parse(await context.params);
    const queue = await paymentLedgerService.getGroupQueue(organizer.user.id, groupId);
    const response = okJson(queue, SUCCESS.statusCode);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
