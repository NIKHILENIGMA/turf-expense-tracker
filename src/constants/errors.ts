export type DomainErrorDefinition = {
  readonly code: string;
  readonly message: string;
  readonly statusCode: number;
};

/**
 * Single source of truth for application domain error codes, default messages, and HTTP statuses.
 * Used with `DomainError.from(DOMAIN_ERRORS.<KEY>)` across services and guards.
 */
export const DOMAIN_ERRORS = {
  UNAUTHORIZED: {
    code: 'UNAUTHORIZED',
    message: 'Organizer authentication required',
    statusCode: 401,
  },
  ORGANIZER_NOT_FOUND: {
    code: 'NOT_FOUND',
    message: 'Organizer account not found',
    statusCode: 404,
  },
  GROUP_NOT_FOUND: {
    code: 'NOT_FOUND',
    message: 'Group not found',
    statusCode: 404,
  },
  GROUP_CREATE_FAILED: {
    code: 'GROUP_CREATE_FAILED',
    message: 'Failed to create group',
    statusCode: 500,
  },
  PLAYER_NOT_FOUND: {
    code: 'NOT_FOUND',
    message: 'Player not found',
    statusCode: 404,
  },
  PLAYER_PHONE_EXISTS: {
    code: 'PLAYER_PHONE_EXISTS',
    message: 'An active player with this phone number already exists in this group',
    statusCode: 409,
  },
  CANNOT_ARCHIVE_ORGANIZER: {
    code: 'CANNOT_ARCHIVE_ORGANIZER',
    message: 'The organizer player record cannot be archived',
    statusCode: 422,
  },
  SESSION_NOT_FOUND: {
    code: 'NOT_FOUND',
    message: 'Session not found',
    statusCode: 404,
  },
  SESSION_CREATE_FAILED: {
    code: 'SESSION_CREATE_FAILED',
    message: 'Failed to create session',
    statusCode: 500,
  },
  SESSION_NOT_EDITABLE: {
    code: 'INVALID_STATE',
    message: 'Only draft sessions can be modified through this operation',
    statusCode: 422,
  },
} as const satisfies Record<string, DomainErrorDefinition>;
