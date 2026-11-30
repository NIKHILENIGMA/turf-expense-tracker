import type { StatusDefinition } from '@/constants/errors';

export class DomainError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, statusCode = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }

  /**
   * Creates a typed `DomainError` from a standard status definition (e.g. `NOT_FOUND`),
   * accepting an optional custom contextual message and structured details.
   */
  static from(
    definition: StatusDefinition,
    message?: string,
    details?: Record<string, unknown>,
  ): DomainError {
    return new DomainError(
      definition.code,
      message ?? definition.message,
      definition.statusCode,
      details,
    );
  }
}
