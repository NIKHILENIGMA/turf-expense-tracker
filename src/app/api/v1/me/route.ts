import { SUCCESS } from '@/constants/errors';
import { UpdateMeInputSchema } from '@/contracts/me';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { groupService } from '@/server/services/groups.service';

/**
 * `PATCH /api/v1/me` — Updates the authenticated organizer's display name and UPI VPA details.
 */
export async function PATCH(request: Request) {
  try {
    const organizer = await requireOrganizer();
    const input = await parseJsonBody(request, UpdateMeInputSchema);
    const profile = await groupService.updateOrganizerProfile(organizer.user.id, input);
    return okJson(profile, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
