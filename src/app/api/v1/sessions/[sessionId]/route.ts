import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { UpdateSessionInputSchema } from '@/contracts/sessions';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { sessionService } from '@/server/services/sessions.service';

const SessionParamsSchema = z.object({
  sessionId: z.uuid('Invalid session ID'),
});

type SessionRouteContext = {
  params: Promise<{ sessionId: string }>;
};

/**
 * `GET /api/v1/sessions/:sessionId` — Loads a full turf session with itemized expenses and attendee shares.
 */
export async function GET(_request: Request, context: SessionRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { sessionId } = SessionParamsSchema.parse(await context.params);
    const detail = await sessionService.getSessionDetail(organizer.user.id, sessionId);
    return okJson(detail, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}

/**
 * `PATCH /api/v1/sessions/:sessionId` — Transactionally updates a draft turf session's metadata,
 * itemized expenses, and attendee shares.
 */
export async function PATCH(request: Request, context: SessionRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { sessionId } = SessionParamsSchema.parse(await context.params);
    const input = await parseJsonBody(request, UpdateSessionInputSchema);
    const updated = await sessionService.updateDraftSession(organizer.user.id, sessionId, input);
    return okJson(updated, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
