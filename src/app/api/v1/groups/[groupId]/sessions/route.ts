import { z } from 'zod';
import { CREATED, SUCCESS } from '@/constants/errors';
import { CreateSessionInputSchema } from '@/contracts/sessions';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { sessionService } from '@/server/services/sessions.service';

const GroupParamsSchema = z.object({
  groupId: z.uuid('Invalid group ID'),
});

type GroupSessionsRouteContext = {
  params: Promise<{ groupId: string }>;
};

/**
 * `GET /api/v1/groups/:groupId/sessions` — Lists all turf sessions for an organizer-owned group.
 */
export async function GET(_request: Request, context: GroupSessionsRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { groupId } = GroupParamsSchema.parse(await context.params);
    const list = await sessionService.listGroupSessions(organizer.user.id, groupId);
    return okJson(list, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * `POST /api/v1/groups/:groupId/sessions` — Creates a new draft turf session in an organizer-owned group.
 */
export async function POST(request: Request, context: GroupSessionsRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { groupId } = GroupParamsSchema.parse(await context.params);
    const input = await parseJsonBody(request, CreateSessionInputSchema);
    const created = await sessionService.createDraftSession(organizer.user.id, groupId, input);
    return okJson(created, CREATED.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
