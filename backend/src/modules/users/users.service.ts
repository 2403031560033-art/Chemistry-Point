import { Prisma, type PrismaClient, type Role, type User, type UserStatus } from '@prisma/client';
import { AppError, ErrorCode, badRequest, conflict, notFound } from '../../lib/errors.js';
import { assertPasswordAcceptable, hashPassword } from '../../lib/password.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { auditSnapshot } from './users.dto.js';
import { normalizeLoginId } from './users.schemas.js';

export interface CreateUserInput {
  role: Role;
  loginId: string;
  name: string;
  initialPassword: string;
  email?: string | null;
  phone?: string | null;
}

export interface UpdateUserInput {
  loginId?: string;
  name?: string;
  email?: string | null;
  phone?: string | null;
}

export interface ListUsersQuery {
  page: number;
  pageSize: number;
  role?: Role;
  status?: UserStatus;
  q?: string;
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
const loginIdTaken = () => conflict(ErrorCode.LOGIN_ID_TAKEN, 'This ID is already in use (IDs are never reused). Choose another.');

export class UsersService {
  constructor(private readonly prisma: PrismaClient) {}

  async create(actor: AuditActor & { id: string }, input: CreateUserInput, ctx: AuditContext): Promise<User> {
    assertPasswordAcceptable(input.initialPassword, input.loginId);
    const passwordHash = await hashPassword(input.initialPassword);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            role: input.role,
            loginId: input.loginId,
            loginIdNormalized: normalizeLoginId(input.loginId),
            name: input.name,
            email: input.email ?? null,
            phone: input.phone ?? null,
            passwordHash,
            mustChangePassword: true, // D-02: change at first login
            createdById: actor.id,
          },
        });
        await writeAudit(
          { actor, action: AuditAction.USER_CREATED, entityType: 'User', entityId: user.id, after: auditSnapshot(user), context: ctx },
          tx,
        );
        return user;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw loginIdTaken();
      throw e;
    }
  }

  async list(query: ListUsersQuery): Promise<{ items: User[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      // D-10: archived users are hidden from normal lists unless explicitly requested.
      status: query.status ?? { not: 'ARCHIVED' },
      ...(query.q
        ? {
            OR: [
              { loginIdNormalized: { contains: query.q.toLowerCase() } },
              { name: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }

  async get(id: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw notFound('User not found.');
    return user;
  }

  async update(actor: AuditActor, id: string, input: UpdateUserInput, ctx: AuditContext): Promise<User> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.user.findUnique({ where: { id } });
        if (!before) throw notFound('User not found.');
        const data: Prisma.UserUpdateInput = {};
        if (input.name !== undefined) data.name = input.name;
        if (input.email !== undefined) data.email = input.email;
        if (input.phone !== undefined) data.phone = input.phone;
        if (input.loginId !== undefined && input.loginId !== before.loginId) {
          data.loginId = input.loginId;
          data.loginIdNormalized = normalizeLoginId(input.loginId);
        }
        const after = await tx.user.update({ where: { id }, data });
        await writeAudit(
          {
            actor,
            action: AuditAction.USER_UPDATED,
            entityType: 'User',
            entityId: id,
            before: auditSnapshot(before),
            after: auditSnapshot(after),
            context: ctx,
          },
          tx,
        );
        return after;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw loginIdTaken();
      throw e;
    }
  }

  /** D-02 / D-45 / D-48: Admin sets a new password; user must change it; all their sessions end. */
  async resetPassword(actor: AuditActor & { id: string }, id: string, newPassword: string, ctx: AuditContext): Promise<User> {
    if (id === actor.id) {
      throw badRequest(ErrorCode.CANNOT_TARGET_SELF, 'Use "Change password" to change your own password.');
    }
    const target = await this.get(id);
    assertPasswordAcceptable(newPassword, target.loginId);
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true, passwordChangedAt: now },
      });
      const revoked = await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'PASSWORD_RESET_BY_ADMIN' },
      });
      await writeAudit(
        {
          actor,
          action: AuditAction.ADMIN_PASSWORD_RESET,
          entityType: 'User',
          entityId: id,
          after: { targetLoginId: target.loginId, targetRole: target.role, sessionsRevoked: revoked.count },
          context: ctx,
        },
        tx,
      );
      return updated;
    });
  }

  /**
   * D-10 / D-39 / D-48 / D-49. The last ACTIVE admin can never be deactivated or archived.
   * Active admin rows are locked FOR UPDATE so two concurrent requests cannot both pass the check.
   */
  async changeStatus(
    actor: AuditActor & { id: string },
    id: string,
    status: UserStatus,
    reason: string | undefined,
    ctx: AuditContext,
  ): Promise<User> {
    if (id === actor.id) {
      throw badRequest(ErrorCode.CANNOT_TARGET_SELF, 'You cannot change the status of your own account.');
    }
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) throw notFound('User not found.');
      if (target.status === status) return target;

      if (target.role === 'ADMIN' && status !== 'ACTIVE') {
        const activeAdmins = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "User" WHERE role = 'ADMIN' AND status = 'ACTIVE' FOR UPDATE`;
        const targetStillActive = activeAdmins.some((r) => r.id === id);
        if (targetStillActive && activeAdmins.length <= 1) {
          throw new AppError(409, ErrorCode.LAST_ACTIVE_ADMIN, 'The last active admin cannot be deactivated or archived.');
        }
      }

      const updated = await tx.user.update({
        where: { id },
        data: {
          status,
          archivedAt: status === 'ARCHIVED' ? now : null,
        },
      });
      let sessionsRevoked = 0;
      if (status !== 'ACTIVE') {
        const r = await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: now, revokedReason: 'STATUS_CHANGED' },
        });
        sessionsRevoked = r.count;
      }
      await writeAudit(
        {
          actor,
          action: AuditAction.USER_STATUS_CHANGED,
          entityType: 'User',
          entityId: id,
          before: { status: target.status },
          after: { status, sessionsRevoked },
          reason: reason ?? null,
          context: ctx,
        },
        tx,
      );
      return updated;
    });
  }
}
