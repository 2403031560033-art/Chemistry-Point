/** Stable machine-readable error codes (PRD §8 error envelope). */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  SESSION_REPLACED: 'SESSION_REPLACED',
  REFRESH_CONFLICT: 'REFRESH_CONFLICT',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  INVALID_CURRENT_PASSWORD: 'INVALID_CURRENT_PASSWORD',
  WEAK_PASSWORD: 'WEAK_PASSWORD',
  FORBIDDEN: 'FORBIDDEN',
  CSRF_REJECTED: 'CSRF_REJECTED',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  LOGIN_ID_TAKEN: 'LOGIN_ID_TAKEN',
  SUBJECT_NAME_TAKEN: 'SUBJECT_NAME_TAKEN',
  BATCH_CODE_TAKEN: 'BATCH_CODE_TAKEN',
  DUPLICATE_ACTIVE_ENROLMENT: 'DUPLICATE_ACTIVE_ENROLMENT',
  INVALID_REFERENCE: 'INVALID_REFERENCE',
  SCHEDULE_CONFLICT: 'SCHEDULE_CONFLICT',
  INVALID_YOUTUBE_LINK: 'INVALID_YOUTUBE_LINK',
  INVALID_STATUS_TRANSITION: 'INVALID_STATUS_TRANSITION',
  CLASS_NOT_LIVE: 'CLASS_NOT_LIVE',
  OFFLINE_CLASS_NO_JOIN: 'OFFLINE_CLASS_NO_JOIN',
  INVALID_FILE_TYPE: 'INVALID_FILE_TYPE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  STORAGE_NOT_CONFIGURED: 'STORAGE_NOT_CONFIGURED',
  STORAGE_ERROR: 'STORAGE_ERROR',
  LAST_ACTIVE_ADMIN: 'LAST_ACTIVE_ADMIN',
  CANNOT_TARGET_SELF: 'CANNOT_TARGET_SELF',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_READY: 'NOT_READY',
  INTERNAL: 'INTERNAL',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details: unknown[] = [],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const unauthenticated = (code: ErrorCode = ErrorCode.UNAUTHENTICATED, message = 'Please sign in.') =>
  new AppError(401, code, message);
export const forbidden = (message = 'You do not have permission to do this.') =>
  new AppError(403, ErrorCode.FORBIDDEN, message);
export const notFound = (message = 'Not found.') => new AppError(404, ErrorCode.NOT_FOUND, message);
export const badRequest = (code: ErrorCode, message: string, details: unknown[] = []) =>
  new AppError(400, code, message, details);
export const conflict = (code: ErrorCode, message: string) => new AppError(409, code, message);
