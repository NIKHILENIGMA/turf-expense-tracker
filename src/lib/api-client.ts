import type { z } from 'zod';

/** Structured validation/domain error details returned by `/api/v1/*` endpoints. */
export type ApiErrorDetails = {
  fieldErrors?: Record<string, string[]>;
  formErrors?: string[];
  [key: string]: unknown;
};

type ApiErrorPayload = {
  code: string;
  message: string;
  details?: ApiErrorDetails;
};

type ApiErrorEnvelope = {
  error: ApiErrorPayload;
};

type ApiSuccessEnvelope<T> = {
  data: T;
};

/**
 * Typed error thrown by `apiFetch()` whenever a `/api/v1/*` endpoint responds
 * with a non-2xx HTTP status or an unexpected response envelope.
 */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetails;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: ApiErrorDetails;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.details = params.details;
  }

  /**
   * Returns the first validation error message for a specific form field path
   * (e.g. `"upiVpa"` or `"expenseItems.0.unitCostPaise"`), if present.
   */
  getFieldError(field: string): string | undefined {
    return this.details?.fieldErrors?.[field]?.[0];
  }
}

/** Type guard for narrowing unknown catch values to `ApiClientError`. */
export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isApiErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (!isRecord(value) || !isRecord(value.error)) {
    return false;
  }
  return typeof value.error.code === 'string' && typeof value.error.message === 'string';
}

function isApiSuccessEnvelope<T>(value: unknown): value is ApiSuccessEnvelope<T> {
  return isRecord(value) && 'data' in value;
}

export type ApiFetchOptions<T> = Omit<RequestInit, 'body'> & {
  /** Plain JSON payload to serialize as the request body (sets `Content-Type: application/json`). */
  json?: unknown;
  /** Raw request body when not using `json`. */
  body?: BodyInit | null;
  /** Optional Zod schema to runtime-validate the unwrapped `data` payload. */
  schema?: z.ZodType<T>;
};

/**
 * Typed JSON fetcher for `/api/v1/*` endpoints.
 * Automatically sends same-origin session cookies, serializes `json` bodies,
 * unwraps `{ data }`, and throws `ApiClientError` on non-2xx responses.
 */
export async function apiFetch<T>(input: string, options: ApiFetchOptions<T> = {}): Promise<T> {
  const { json, body, headers: rawHeaders, schema, ...restInit } = options;
  const headers = new Headers(rawHeaders);

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let resolvedBody = body;
  if (json !== undefined) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    resolvedBody = JSON.stringify(json);
  }

  const response = await fetch(input, {
    credentials: 'same-origin',
    ...restInit,
    headers,
    body: resolvedBody,
  });

  let parsedBody: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    if (isApiErrorEnvelope(parsedBody)) {
      throw new ApiClientError({
        status: response.status,
        code: parsedBody.error.code,
        message: parsedBody.error.message,
        details: parsedBody.error.details,
      });
    }

    throw new ApiClientError({
      status: response.status,
      code: `HTTP_${response.status}`,
      message: response.statusText || 'Request failed',
    });
  }

  if (!isApiSuccessEnvelope<T>(parsedBody)) {
    throw new ApiClientError({
      status: response.status,
      code: 'INVALID_RESPONSE',
      message: 'Unexpected response format from server',
    });
  }

  return schema ? schema.parse(parsedBody.data) : parsedBody.data;
}
