import type { NextFunction, Request, Response } from 'express';
import type { AppDeps } from '../deps.js';
import { AppError, ErrorCode } from '../lib/errors.js';

export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'CoachingOS';

/**
 * Anti-CSRF for cookie-authenticated endpoints (refresh):
 *  1. a custom header that cross-site forms cannot set without a CORS preflight, and
 *  2. if the browser sends an Origin header, it must be on the allowlist.
 */
export function csrfGuard(deps: AppDeps) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
      throw new AppError(403, ErrorCode.CSRF_REJECTED, 'Request rejected.');
    }
    const origin = req.get('origin');
    if (origin && !deps.env.CLIENT_ORIGIN.includes(origin)) {
      throw new AppError(403, ErrorCode.CSRF_REJECTED, 'Request rejected.');
    }
    next();
  };
}
