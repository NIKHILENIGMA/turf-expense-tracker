export type StatusDefinition = {
  readonly code: string;
  readonly message: string;
  readonly statusCode: number;
};

/** Standard success status definitions for API responses. */
export const SUCCESS = {
  code: 'SUCCESS',
  message: 'OK',
  statusCode: 200,
} as const satisfies StatusDefinition;

export const CREATED = {
  code: 'CREATED',
  message: 'Resource created',
  statusCode: 201,
} as const satisfies StatusDefinition;

/** Standard reusable error status definitions for services and route handlers. */
export const BAD_REQUEST = {
  code: 'BAD_REQUEST',
  message: 'Bad request',
  statusCode: 400,
} as const satisfies StatusDefinition;

export const VALIDATION_ERROR = {
  code: 'VALIDATION_ERROR',
  message: 'Validation failed',
  statusCode: 400,
} as const satisfies StatusDefinition;

export const UNAUTHORIZED = {
  code: 'UNAUTHORIZED',
  message: 'Authentication required',
  statusCode: 401,
} as const satisfies StatusDefinition;

export const FORBIDDEN = {
  code: 'FORBIDDEN',
  message: 'Access denied',
  statusCode: 403,
} as const satisfies StatusDefinition;

export const NOT_FOUND = {
  code: 'NOT_FOUND',
  message: 'Resource not found',
  statusCode: 404,
} as const satisfies StatusDefinition;

export const CONFLICT = {
  code: 'CONFLICT',
  message: 'Resource conflict',
  statusCode: 409,
} as const satisfies StatusDefinition;

export const UNPROCESSABLE_ENTITY = {
  code: 'UNPROCESSABLE_ENTITY',
  message: 'Unprocessable entity',
  statusCode: 422,
} as const satisfies StatusDefinition;

export const TOO_MANY_REQUESTS = {
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many requests',
  statusCode: 429,
} as const satisfies StatusDefinition;

export const INTERNAL_SERVER_ERROR = {
  code: 'INTERNAL_SERVER_ERROR',
  message: 'Internal server error',
  statusCode: 500,
} as const satisfies StatusDefinition;

/** Grouped export for namespace-style access when preferred. */
export const DOMAIN_ERRORS = {
  BAD_REQUEST,
  VALIDATION_ERROR,
  UNAUTHORIZED,
  FORBIDDEN,
  NOT_FOUND,
  CONFLICT,
  UNPROCESSABLE_ENTITY,
  TOO_MANY_REQUESTS,
  INTERNAL_SERVER_ERROR,
} as const;
