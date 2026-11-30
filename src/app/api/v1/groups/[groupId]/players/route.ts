import { z } from 'zod';
import { CREATED, SUCCESS } from '@/constants/errors';
import { CreatePlayerInputSchema } from '@/contracts/players';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { playerService } from '@/server/services/players.service';

const GroupParamsSchema = z.object({
  groupId: z.uuid('Invalid group ID'),
});

type GroupPlayersRouteContext = {
  params: Promise<{ groupId: string }>;
};

/**
 * `GET /api/v1/groups/:groupId/players` — Lists all active non-guest players in an organizer-owned group.
 */
export async function GET(_request: Request, context: GroupPlayersRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { groupId } = GroupParamsSchema.parse(await context.params);
    const list = await playerService.listGroupPlayers(organizer.user.id, groupId);
    return okJson(list, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * `POST /api/v1/groups/:groupId/players` — Adds a new roster player to an organizer-owned group.
 */
export async function POST(request: Request, context: GroupPlayersRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { groupId } = GroupParamsSchema.parse(await context.params);
    const input = await parseJsonBody(request, CreatePlayerInputSchema);
    const created = await playerService.createPlayer(organizer.user.id, groupId, input);
    return okJson(created, CREATED.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
