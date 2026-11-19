import type { NextFunction, Request, Response } from 'express';
import type { AppDeps } from '../deps.js';
import { AppError, ErrorCode, forbidden, unauthenticated } from '../lib/errors.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';
import { AuditAction, writeAudit } from '../modules/audit/audit.service.js';
import type { Access } from '../http/route.js';
import { auditContext } from '../http/context.js';

/**
 * Verifies the Bearer access token, then loads the DB session + user on EVERY request.
 * A revoked (replaced/reset/logged-out) or expired session, or a non-ACTIVE user, is rejected
 * immediately even if the 15-minute JWT is still valid (D-04, D-10).
 */
export function authenticate(deps: AppDeps) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.get('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match?.[1]) throw unauthenticated();
    const claims = verifyAccessToken(match[1], deps.env.JWT_ACCESS_SECRET);

    const session = await deps.prisma.session.findUnique({
      where: { id: claims.sid },
      include: { user: true },
    });
    if (!session || session.userId !== claims.sub) throw unauthenticated();
    if (session.revokedAt) {
      if (session.revokedReason === 'REPLACED_BY_NEW_LOGIN') {
        throw unauthenticated(ErrorCode.SESSION_REPLACED, 'You were signed out because your account was signed in on another device.');
      }
      throw unauthenticated(ErrorCode.UNAUTHENTICATED, 'Your session has ended. Please sign in again.');
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      throw unauthenticated(ErrorCode.SESSION_EXPIRED, 'Your session expired. Please sign in again.');
    }
    if (session.user.status !== 'ACTIVE') throw unauthenticated();

    const { user, ...sessionOnly } = session;
    req.auth = { user, session: sessionOnly };
    next();
  };
}

/** Role check (deny by default) and the forced-password-change gate. Uses the DB role, not the token claim. */
export function gate(deps: AppDeps, acc: Extract<Access, { kind: 'auth' }>) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const auth = req.auth;
    if (!auth) throw unauthenticated();
    if (!acc.roles.includes(auth.user.role)) {
      await writeAudit(
        {
          actor: { type: 'USER', id: auth.user.id, loginId: auth.user.loginId },
          action: AuditAction.PERMISSION_DENIED,
          entityType: 'Route',
          entityId: `${req.method} ${req.baseUrl}${req.route?.path ?? ''}`.slice(0, 64),
          context: auditContext(req),
        },
        deps.prisma,
      ).catch((err) => deps.logger.error({ err }, 'audit write failed'));
      throw forbidden();
    }
    if (auth.user.mustChangePassword && !acc.allowDuringPasswordChange) {
      throw new AppError(403, ErrorCode.PASSWORD_CHANGE_REQUIRED, 'You must change your password before continuing.');
    }
    next();
  };
}
