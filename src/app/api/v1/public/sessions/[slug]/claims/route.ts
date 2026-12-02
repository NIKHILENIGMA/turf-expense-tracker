import { z } from 'zod';
import { CREATED, SUCCESS, TOO_MANY_REQUESTS } from '@/constants/errors';
import { CreatePublicClaimInputSchema, PublicSlugParamSchema } from '@/contracts/public-session';
import { DomainError } from '@/server/errors';
import { handleRouteError, okJson, parseJsonBody } from '@/server/http';
import { extractClientIp, publicClaimRateLimiter } from '@/server/rate-limit';
import { publicSessionService } from '@/server/services/public-session.service';

const PublicSlugRouteParamsSchema = z.object({
  slug: PublicSlugParamSchema,
});

type PublicSessionRouteContext = {
  params: Promise<{ slug: string }>;
};

/**
 * `POST /api/v1/public/sessions/:slug/claims` — Rate-limited, idempotent public
 * endpoint allowing an anonymous player to submit or update an `"I've Paid"` claim.
 */
export async function POST(request: Request, context: PublicSessionRouteContext) {
  try {
    const rateLimit = publicClaimRateLimiter.check(extractClientIp(request));
    if (!rateLimit.allowed) {
      const response = handleRouteError(
        DomainError.from(
          TOO_MANY_REQUESTS,
          'Too many payment claims from this network. Please wait a moment and try again.',
          { retryAfterSec: rateLimit.retryAfterSec },
        ),
      );
      response.headers.set('Retry-After', String(rateLimit.retryAfterSec));
      return response;
    }

    const { slug } = PublicSlugRouteParamsSchema.parse(await context.params);
    const input = await parseJsonBody(request, CreatePublicClaimInputSchema);
    const { result, created } = await publicSessionService.submitPublicClaim(slug, input);

    const response = okJson(result, created ? CREATED.statusCode : SUCCESS.statusCode);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
