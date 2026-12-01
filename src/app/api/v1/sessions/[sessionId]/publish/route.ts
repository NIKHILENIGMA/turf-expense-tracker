import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { PublishSessionInputSchema } from '@/contracts/split';
import { requireOrganizer } from '@/server/auth';
import { handleRouteError, okJson } from '@/server/http';
import { sessionSplitService } from '@/server/services/session-split.service';

const SessionParamsSchema = z.object({
  sessionId: z.uuid('Invalid session ID'),
});

type SessionRouteContext = {
  params: Promise<{ sessionId: string }>;
};

async function parseOptionalJsonBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const rawText = await request.text();
  const parsed: unknown = rawText.trim().length === 0 ? {} : JSON.parse(rawText);
  return schema.parse(parsed);
}

/**
 * `POST /api/v1/sessions/:sessionId/publish` — Transactionally locks, splits, and publishes a
 * draft turf session with a unique shareable `/s/[slug]` link (idempotent if already published).
 */
export async function POST(request: Request, context: SessionRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { sessionId } = SessionParamsSchema.parse(await context.params);
    const input = await parseOptionalJsonBody(request, PublishSessionInputSchema);
    const published = await sessionSplitService.publishSession(organizer.user.id, sessionId, input);
    return okJson(published, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
