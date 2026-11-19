import type { Session, User } from '@prisma/client';
import type { AppDeps } from '../../deps.js';
import { AppError, ErrorCode, badRequest, notFound, unauthenticated } from '../../lib/errors.js';
import { randomToken, sha256Hex } from '../../lib/crypto.js';
import { assertPasswordAcceptable, hashPassword, verifyAgainstDummy, verifyPassword } from '../../lib/password.js';
import { AuditAction, writeAudit, type AuditContext } from '../audit/audit.service.js';
import { normalizeLoginId } from '../users/users.schemas.js';
import { signAccessToken } from './tokens.js';
import { LoginIpLimiter } from './login-limiter.js';

/** Same response for unknown ID, wrong password, inactive or archived account (no enumeration). */
const GENERIC_LOGIN_ERROR =
  'Invalid ID or password. Please check your credentials or contact the institute office.';

/** Two tabs refreshing at the same moment must not be treated as token theft. */
const REFRESH_GRACE_MS = 10_000;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  session: Session;
  user: User;
}

export class AuthService {
  private readonly ipLimiter: LoginIpLimiter;

  constructor(private readonly deps: AppDeps) {
    this.ipLimiter = new LoginIpLimiter(deps);
  }

  private accessTokenFor(user: User, session: Session): string {
    return signAccessToken(
      { sub: user.id, sid: session.id, role: user.role },
      this.deps.env.JWT_ACCESS_SECRET,
      this.deps.env.ACCESS_TOKEN_TTL_SECONDS,
    );
  }

  async login(loginIdRaw: string, password: string, ctx: AuditContext): Promise<IssuedTokens> {
    const { prisma, env } = this.deps;
    const ip = ctx.ip ?? 'unknown';
    const loginId = normalizeLoginId(loginIdRaw).slice(0, 64);

    if (await this.ipLimiter.isBlocked(ip)) {
      throw new AppError(429, ErrorCode.RATE_LIMITED, 'Too many failed sign-in attempts from this network. Please wait and try again.');
    }

    const fail = async (reason: string, user?: User): Promise<never> => {
      await this.ipLimiter.recordFailure(ip);
      await writeAudit(
        {
          actor: user
            ? { type: 'USER', id: user.id, loginId: user.loginId }
            : { type: 'ANONYMOUS', loginId: loginId.slice(0, 32) },
          action: AuditAction.AUTH_LOGIN_FAILED,
          entityType: 'User',
          entityId: user?.id,
          reason,
          context: ctx,
        },
        prisma,
      );
      throw new AppError(401, ErrorCode.INVALID_CREDENTIALS, GENERIC_LOGIN_ERROR);
    };

    const user = await prisma.user.findUnique({ where: { loginIdNormalized: loginId } });
    if (!user) {
      await verifyAgainstDummy(password);
      return fail('UNKNOWN_ID');
    }

    const ok = await verifyPassword(user.passwordHash, password);
    if (!ok) {
      return fail('BAD_PASSWORD', user);
    }

    if (user.status !== 'ACTIVE') {
      // Correct password but blocked by Admin (D-10). Pending fees are never checked here.
      return fail(`STATUS_${user.status}`, user);
    }

    const now = new Date();
    const refreshToken = randomToken();
    const result = await prisma.$transaction(async (tx) => {
      const freshUser = await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });
      let replaced = 0;
      if (user.role !== 'ADMIN') {
        // D-04: one active session for Students and Teachers; a new login replaces the old one.
        const r = await tx.session.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: now, revokedReason: 'REPLACED_BY_NEW_LOGIN' },
        });
        replaced = r.count;
      }
      const session = await tx.session.create({
        data: {
          userId: user.id,
          expiresAt: new Date(now.getTime() + env.SESSION_TTL_DAYS * 86_400_000),
          userAgent: ctx.userAgent?.slice(0, 400) ?? null,
          ip: ctx.ip?.slice(0, 64) ?? null,
          refreshTokens: { create: { tokenHash: sha256Hex(refreshToken) } },
        },
      });
      const actor = { type: 'USER' as const, id: user.id, loginId: user.loginId };
      if (replaced > 0) {
        await writeAudit(
          { actor, action: AuditAction.AUTH_SESSION_REPLACED, entityType: 'User', entityId: user.id, after: { replacedSessions: replaced }, context: ctx },
          tx,
        );
      }
      await writeAudit(
        { actor, action: AuditAction.AUTH_LOGIN_SUCCESS, entityType: 'Session', entityId: session.id, context: ctx },
        tx,
      );
      return { session, user: freshUser };
    });

    return { ...result, refreshToken, accessToken: this.accessTokenFor(result.user, result.session) };
  }

  async refresh(rawToken: string | undefined, ctx: AuditContext): Promise<IssuedTokens> {
    const { prisma } = this.deps;
    if (!rawToken || rawToken.length > 200) throw unauthenticated();

    const rt = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(rawToken) },
      include: { session: { include: { user: true } } },
    });
    if (!rt) throw unauthenticated();
    const { session } = rt;
    const { user } = session;
    const now = new Date();

    if (session.revokedAt) {
      if (session.revokedReason === 'REPLACED_BY_NEW_LOGIN') {
        throw unauthenticated(ErrorCode.SESSION_REPLACED, 'You were signed out because your account was signed in on another device.');
      }
      throw unauthenticated(ErrorCode.UNAUTHENTICATED, 'Your session has ended. Please sign in again.');
    }
    if (session.expiresAt <= now) {
      throw unauthenticated(ErrorCode.SESSION_EXPIRED, 'Your session expired. Please sign in again.');
    }
    if (user.status !== 'ACTIVE') throw unauthenticated();

    if (rt.rotatedAt) {
      if (now.getTime() - rt.rotatedAt.getTime() <= REFRESH_GRACE_MS) {
        throw unauthenticated(ErrorCode.REFRESH_CONFLICT, 'Session refresh already in progress. Retry.');
      }
      // Reuse of an old refresh token: assume theft, kill the whole session.
      await prisma.$transaction(async (tx) => {
        await tx.session.update({ where: { id: session.id }, data: { revokedAt: now, revokedReason: 'REUSE_DETECTED' } });
        await writeAudit(
          {
            actor: { type: 'USER', id: user.id, loginId: user.loginId },
            action: AuditAction.AUTH_REFRESH_REUSE_DETECTED,
            entityType: 'Session',
            entityId: session.id,
            context: ctx,
          },
          tx,
        );
      });
      throw unauthenticated(ErrorCode.UNAUTHENTICATED, 'Your session has ended. Please sign in again.');
    }

    const newToken = randomToken();
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({
        where: { id: rt.id, rotatedAt: null },
        data: { rotatedAt: now },
      });
      if (claimed.count !== 1) {
        throw unauthenticated(ErrorCode.REFRESH_CONFLICT, 'Session refresh already in progress. Retry.');
      }
      await tx.refreshToken.create({ data: { sessionId: session.id, tokenHash: sha256Hex(newToken) } });
      await tx.session.update({ where: { id: session.id }, data: { lastUsedAt: now } });
    });

    const { user: _u, ...sessionOnly } = session;
    return { accessToken: this.accessTokenFor(user, sessionOnly), refreshToken: newToken, session: sessionOnly, user };
  }

  async logout(user: User, session: Session, ctx: AuditContext): Promise<void> {
    const now = new Date();
    await this.deps.prisma.$transaction(async (tx) => {
      await tx.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'LOGOUT' },
      });
      await writeAudit(
        { actor: { type: 'USER', id: user.id, loginId: user.loginId }, action: AuditAction.AUTH_LOGOUT, entityType: 'Session', entityId: session.id, context: ctx },
        tx,
      );
    });
  }

  async changePassword(user: User, session: Session, currentPassword: string, newPassword: string, ctx: AuditContext): Promise<User> {
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      throw badRequest(ErrorCode.INVALID_CURRENT_PASSWORD, 'Your current password is not correct.');
    }
    assertPasswordAcceptable(newPassword, user.loginId);
    if (await verifyPassword(user.passwordHash, newPassword)) {
      // D-43: the new password must differ from the current one (which is the Admin-set one at first login).
      throw badRequest(ErrorCode.WEAK_PASSWORD, 'Choose a new password that is different from your current one.', [
        { path: 'newPassword', message: 'Choose a new password that is different from your current one.' },
      ]);
    }
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    return this.deps.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false, passwordChangedAt: now },
      });
      const revoked = await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null, id: { not: session.id } },
        data: { revokedAt: now, revokedReason: 'PASSWORD_CHANGED' },
      });
      await writeAudit(
        {
          actor: { type: 'USER', id: user.id, loginId: user.loginId },
          action: AuditAction.AUTH_PASSWORD_CHANGED,
          entityType: 'User',
          entityId: user.id,
          after: { wasForced: user.mustChangePassword, otherSessionsRevoked: revoked.count },
          context: ctx,
        },
        tx,
      );
      return updated;
    });
  }

  async listSessions(userId: string): Promise<Session[]> {
    return this.deps.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeOwnSession(user: User, sessionId: string, ctx: AuditContext): Promise<void> {
    const now = new Date();
    await this.deps.prisma.$transaction(async (tx) => {
      // Ownership is part of the WHERE clause: another user's session is indistinguishable from "not found".
      const r = await tx.session.updateMany({
        where: { id: sessionId, userId: user.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'REVOKED_BY_USER' },
      });
      if (r.count !== 1) throw notFound('Session not found.');
      await writeAudit(
        { actor: { type: 'USER', id: user.id, loginId: user.loginId }, action: AuditAction.SESSION_REVOKED, entityType: 'Session', entityId: sessionId, context: ctx },
        tx,
      );
    });
  }

  /** D-40: Students and teachers (and admins) can change their own phone number. Name, ID, subject and batches are Admin-only. */
  async updateOwnPhone(user: User, phone: string | null, ctx: AuditContext): Promise<User> {
    return this.deps.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { phone },
      });
      await writeAudit(
        {
          actor: { type: 'USER', id: user.id, loginId: user.loginId },
          action: AuditAction.USER_SELF_PROFILE_UPDATED,
          entityType: 'User',
          entityId: user.id,
          before: { phone: user.phone },
          after: { phone: updated.phone },
          context: ctx,
        },
        tx,
      );
      return updated;
    });
  }
}
