import { CREATED, SUCCESS } from '@/constants/errors';
import { CreateGroupInputSchema } from '@/contracts/groups';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { groupService } from '@/server/services/groups.service';

/**
 * `GET /api/v1/groups` — Lists all active turf groups owned by the authenticated organizer.
 */
export async function GET() {
  try {
    const organizer = await requireOrganizer();
    const list = await groupService.listOrganizerGroups(organizer.user.id);
    return okJson(list, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * `POST /api/v1/groups` — Creates a new turf group and seeds the organizer's own player row.
 */
export async function POST(request: Request) {
  try {
    const organizer = await requireOrganizer();
    const input = await parseJsonBody(request, CreateGroupInputSchema);
    const created = await groupService.createGroup(organizer.user.id, organizer.user.name, input);
    return okJson(created, CREATED.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
