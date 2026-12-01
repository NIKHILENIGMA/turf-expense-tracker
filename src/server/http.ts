import 'server-only';
import { NextResponse } from 'next/server';
import { ZodError, type z } from 'zod';
import { BAD_REQUEST, INTERNAL_SERVER_ERROR, SUCCESS, VALIDATION_ERROR } from '@/constants/errors';
import { DomainError } from '@/server/errors';

/** Standard success response envelope returned by all `/api/v1/*` endpoints. */
export type ApiSuccessEnvelope<T> = {
  data: T;
};

/** Standard error response envelope returned by all `/api/v1/*` endpoints. */
export type ApiErrorEnvelope = {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
};

/**
 * Formats a `ZodError` into structured `fieldErrors` (keyed by dot-joined path)
 * and top-level `formErrors` so client forms can render inline validation feedback.
 */
function formatZodErrorDetails(error: ZodError): Record<string, unknown> {
  const fieldErrors: Record<string, string[]> = {};
  const formErrors: string[] = [];

  for (const issue of error.issues) {
    if (issue.path.length === 0) {
      formErrors.push(issue.message);
      continue;
    }

    const key = issue.path.map(String).join('.');
    const existing = fieldErrors[key];
    if (existing) {
      existing.push(issue.message);
    } else {
      fieldErrors[key] = [issue.message];
    }
  }

  return {
    fieldErrors,
    ...(formErrors.length > 0 ? { formErrors } : {}),
  };
}

/**
 * Wraps a response payload in the standard `{ data }` JSON envelope with the given HTTP status.
 */
export function okJson<T>(
  data: T,
  status: number = SUCCESS.statusCode,
): NextResponse<ApiSuccessEnvelope<T>> {
  return NextResponse.json({ data }, { status });
}

/**
 * Safely reads and validates a JSON request body against a Zod schema.
 * Maps malformed JSON payloads to `400 BAD_REQUEST` and schema failures to `ZodError`.
 */
export async function parseJsonBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw DomainError.from(BAD_REQUEST, 'Invalid JSON request body');
  }

  return schema.parse(raw);
}

/**
 * Maps `DomainError`, `ZodError`, malformed-JSON `SyntaxError`, and unexpected errors
 * into the standard `{ error: { code, message, details? } }` JSON envelope with matching
 * HTTP status codes. Never leaks internal stack traces or database errors to clients.
 */
export function handleRouteError(error: unknown): NextResponse<ApiErrorEnvelope> {
  if (error instanceof DomainError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      },
      { status: error.statusCode },
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: VALIDATION_ERROR.code,
          message: error.issues[0]?.message ?? VALIDATION_ERROR.message,
          details: formatZodErrorDetails(error),
        },
      },
      { status: VALIDATION_ERROR.statusCode },
    );
  }

  if (error instanceof SyntaxError) {
    return NextResponse.json(
      {
        error: {
          code: BAD_REQUEST.code,
          message: 'Invalid JSON request body',
        },
      },
      { status: BAD_REQUEST.statusCode },
    );
  }

  console.error('[API_ERROR]', error);
  return NextResponse.json(
    {
      error: {
        code: INTERNAL_SERVER_ERROR.code,
        message: INTERNAL_SERVER_ERROR.message,
      },
    },
    { status: INTERNAL_SERVER_ERROR.statusCode },
  );
}
