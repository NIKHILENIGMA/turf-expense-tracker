import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { UpdatePlayerInputSchema } from '@/contracts/players';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { playerService } from '@/server/services/players.service';

const PlayerParamsSchema = z.object({
  playerId: z.uuid('Invalid player ID'),
});

type PlayerRouteContext = {
  params: Promise<{ playerId: string }>;
};

/**
 * `PATCH /api/v1/players/:playerId` — Partially updates an active player's roster details.
 */
export async function PATCH(request: Request, context: PlayerRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { playerId } = PlayerParamsSchema.parse(await context.params);
    const input = await parseJsonBody(request, UpdatePlayerInputSchema);
    const updated = await playerService.updatePlayer(organizer.user.id, playerId, input);
    return okJson(updated, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * `DELETE /api/v1/players/:playerId` — Soft-archives a non-organizer player row.
 */
export async function DELETE(_request: Request, context: PlayerRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { playerId } = PlayerParamsSchema.parse(await context.params);
    const archived = await playerService.archivePlayer(organizer.user.id, playerId);
    return okJson(archived, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
