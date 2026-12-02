import { z } from 'zod';
import { SUCCESS } from '@/constants/errors';
import { PublicSlugParamSchema } from '@/contracts/public-session';
import { handleRouteError, okJson } from '@/server/http';
import { publicSessionService } from '@/server/services/public-session.service';

const PublicSlugRouteParamsSchema = z.object({
  slug: PublicSlugParamSchema,
});

type PublicSessionRouteContext = {
  params: Promise<{ slug: string }>;
};

/**
 * `GET /api/v1/public/sessions/:slug` — Public capability-scoped endpoint returning
 * the redacted published/settled session breakdown, attendee shares, pending claims,
 * and dual-segment recovery summary.
 */
export async function GET(_request: Request, context: PublicSessionRouteContext) {
  try {
    const { slug } = PublicSlugRouteParamsSchema.parse(await context.params);
    const data = await publicSessionService.getPublicSessionBySlug(slug);
    const response = okJson(data, SUCCESS.statusCode);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
