import type { DomainErrorDefinition } from '@/constants/errors';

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
   * Creates a typed `DomainError` from a centralized `DOMAIN_ERRORS` catalog entry.
   */
  static from(
    definition: DomainErrorDefinition,
    details?: Record<string, unknown>,
    messageOverride?: string,
  ): DomainError {
    return new DomainError(
      definition.code,
      messageOverride ?? definition.message,
      definition.statusCode,
      details,
    );
  }
}
