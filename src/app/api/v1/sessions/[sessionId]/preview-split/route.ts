import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { PreviewSplitInputSchema } from '@/contracts/split';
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
 * `POST /api/v1/sessions/:sessionId/preview-split` — Read-only dry-run weighted split preview
 * for an organizer-owned session (supports empty body `{}` or optional draft overrides).
 */
export async function POST(request: Request, context: SessionRouteContext) {
  try {
    const organizer = await requireOrganizer();
    const { sessionId } = SessionParamsSchema.parse(await context.params);
    const input = await parseOptionalJsonBody(request, PreviewSplitInputSchema);
    const preview = await sessionSplitService.previewSplit(organizer.user.id, sessionId, input);
    return okJson(preview, SUCCESS.statusCode);
  } catch (error) {
    return handleRouteError(error);
  }
}
