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

/**
 * D-49 & D-37b: Ensures `loginIdNormalized` was never permanently deleted.
 */
export async function assertLoginIdNotReserved(
  db: Prisma.TransactionClient | PrismaClient,
  loginIdNormalized: string,
): Promise<void> {
  const reserved = await db.deletedLoginId.findUnique({
    where: { loginIdNormalized },
    select: { loginIdNormalized: true },
  });
  if (reserved) {
    throw loginIdTaken();
  }
}

export class UsersService {
  constructor(private readonly prisma: PrismaClient) {}

  async create(actor: AuditActor & { id: string }, input: CreateUserInput, ctx: AuditContext): Promise<User> {
    assertPasswordAcceptable(input.initialPassword, input.loginId);
    const passwordHash = await hashPassword(input.initialPassword);
    const loginIdNormalized = normalizeLoginId(input.loginId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await assertLoginIdNotReserved(tx, loginIdNormalized);
        const user = await tx.user.create({
          data: {
            role: input.role,
            loginId: input.loginId,
            loginIdNormalized,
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
          const nextNorm = normalizeLoginId(input.loginId);
          await assertLoginIdNotReserved(tx, nextNorm);
          data.loginId = input.loginId;
          data.loginIdNormalized = nextNorm;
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

  /**
   * Phase 8A (D-37b / D-49 / D-50b): Safe permanent delete for accounts created by mistake.
   * - ADMIN accounts cannot be permanently deleted in Version 1 (archive only).
   * - Requires `confirmLoginId` matching the user's `loginId` (case-insensitive) and a non-empty `reason`.
   * - STUDENT: allowed ONLY if the student has NO fee account or ledger entry, NO attendance record,
   *   NO assessment attempt or result (or re-attempt grant / class join), NO enrolment history,
   *   and NO planner data (`RankerWeeklyCheckIn` / `RankerPlanTask` / `RankerRecommendation`) or notifications.
   * - TEACHER: allowed ONLY if the teacher has NO classes, study materials, recorded lectures,
   *   assessments, ranker recommendations, attendance records/corrections, subjective grades, or batch assignments.
   * - MANAGER: allowed ONLY if the Manager recorded NO payment (`FeeLedgerEntry`).
   * - Reserves `loginIdNormalized` in `DeletedLoginId` so the login ID can NEVER be reused.
   * - Writes `USER_PERMANENTLY_DELETED` to `AuditLog` with the deleted person's loginId, name, role, actor, and reason.
   */
  async permanentDelete(
    actor: AuditActor & { id: string },
    targetUserId: string,
    input: { confirmLoginId: string; reason: string },
    ctx: AuditContext,
    expectedRole?: Role,
  ): Promise<{ deletedUserId: string; loginId: string; name: string; role: Role }> {
    if (targetUserId === actor.id) {
      throw badRequest(ErrorCode.CANNOT_TARGET_SELF, 'You cannot permanently delete your own account.');
    }

    const reason = input.reason.trim();
    if (!reason) {
      throw badRequest(ErrorCode.VALIDATION_ERROR, 'A reason is required to permanently delete an account.');
    }

    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: targetUserId } });
      if (!target || (expectedRole && target.role !== expectedRole)) {
        throw notFound('Account not found.');
      }

      if (target.role === 'ADMIN') {
        throw badRequest(
          ErrorCode.ADMIN_DELETE_NOT_ALLOWED,
          'ADMIN accounts cannot be permanently deleted in Version 1. Please archive the account instead.',
        );
      }

      if (normalizeLoginId(input.confirmLoginId.trim()) !== target.loginIdNormalized) {
        throw badRequest(
          ErrorCode.CONFIRM_LOGIN_ID_MISMATCH,
          `Confirmation ID "${input.confirmLoginId}" does not match the account login ID "${target.loginId}".`,
        );
      }

      const blockingReasons: string[] = [];

      if (target.role === 'STUDENT') {
        const [
          feeAccountCount,
          ledgerCount,
          attendanceCount,
          attemptCount,
          reattemptGrantCount,
          classJoinCount,
          enrolmentCount,
          checkInCount,
          taskCount,
          recCount,
          notificationCount,
        ] = await Promise.all([
          tx.feeAccount.count({ where: { studentUserId: target.id } }),
          tx.feeLedgerEntry.count({ where: { actorUserId: target.id } }),
          tx.attendanceRecord.count({ where: { studentUserId: target.id } }),
          tx.assessmentAttempt.count({ where: { studentUserId: target.id } }),
          tx.assessmentReattemptGrant.count({ where: { studentUserId: target.id } }),
          tx.classJoin.count({ where: { studentUserId: target.id } }),
          tx.enrolment.count({ where: { studentUserId: target.id } }),
          tx.rankerWeeklyCheckIn.count({ where: { studentUserId: target.id } }),
          tx.rankerPlanTask.count({ where: { studentUserId: target.id } }),
          tx.rankerRecommendation.count({ where: { studentUserId: target.id } }),
          tx.notification.count({ where: { studentUserId: target.id } }),
        ]);

        if (feeAccountCount > 0 || ledgerCount > 0) blockingReasons.push('fee accounts or ledger entries');
        if (attendanceCount > 0 || classJoinCount > 0) blockingReasons.push('attendance or class join records');
        if (attemptCount > 0 || reattemptGrantCount > 0) blockingReasons.push('assessment attempts or results');
        if (enrolmentCount > 0) blockingReasons.push('batch enrolment history');
        if (checkInCount > 0 || taskCount > 0 || recCount > 0) blockingReasons.push('Ranker planner data or recommendations');
        if (notificationCount > 0) blockingReasons.push('notifications');
      } else if (target.role === 'TEACHER') {
        const [
          classCount,
          materialCount,
          lectureCount,
          assessmentCount,
          recCount,
          batchTeacherCount,
          markedAttendanceCount,
          updatedAttendanceCount,
          correctionCount,
          gradeCount,
          reattemptGivenCount,
        ] = await Promise.all([
          tx.classSession.count({ where: { teacherUserId: target.id } }),
          tx.studyMaterial.count({ where: { uploadedById: target.id } }),
          tx.recordedLecture.count({ where: { uploadedById: target.id } }),
          tx.assessment.count({ where: { createdById: target.id } }),
          tx.rankerRecommendation.count({ where: { teacherUserId: target.id } }),
          tx.batchTeacher.count({ where: { teacherUserId: target.id } }),
          tx.attendanceRecord.count({ where: { markedById: target.id } }),
          tx.attendanceRecord.count({ where: { updatedById: target.id } }),
          tx.attendanceCorrection.count({ where: { correctedById: target.id } }),
          tx.subjectiveGrade.count({ where: { gradedById: target.id } }),
          tx.assessmentReattemptGrant.count({ where: { grantedById: target.id } }),
        ]);

        if (classCount > 0) blockingReasons.push('scheduled classes');
        if (materialCount > 0) blockingReasons.push('uploaded study materials');
        if (lectureCount > 0) blockingReasons.push('recorded lectures');
        if (assessmentCount > 0 || gradeCount > 0 || reattemptGivenCount > 0) blockingReasons.push('assessments or grading records');
        if (recCount > 0) blockingReasons.push('Ranker recommendations');
        if (batchTeacherCount > 0) blockingReasons.push('batch assignments');
        if (markedAttendanceCount > 0 || updatedAttendanceCount > 0 || correctionCount > 0) {
          blockingReasons.push('attendance records marked by this teacher');
        }
      } else if (target.role === 'MANAGER') {
        const [ledgerCount, feeAccountCreatedCount] = await Promise.all([
          tx.feeLedgerEntry.count({ where: { actorUserId: target.id } }),
          tx.feeAccount.count({ where: { createdById: target.id } }),
        ]);
        if (ledgerCount > 0 || feeAccountCreatedCount > 0) {
          blockingReasons.push('recorded fee payments or fee accounts');
        }
      }

      if (blockingReasons.length > 0) {
        throw conflict(
          ErrorCode.CANNOT_DELETE_ACCOUNT_WITH_RECORDS,
          `Cannot permanently delete "${target.loginId}" (${target.name}) because the account has ${blockingReasons.join(', ')}. Please Archive the account instead so historical records remain intact.`,
        );
      }

      // Reserve the login ID permanently in DeletedLoginId
      await tx.deletedLoginId.upsert({
        where: { loginIdNormalized: target.loginIdNormalized },
        create: {
          loginIdNormalized: target.loginIdNormalized,
          loginId: target.loginId,
          deletedUserId: target.id,
          deletedRole: target.role,
          deletedName: target.name,
          deletedByUserId: actor.id,
          reason,
        },
        update: {
          deletedUserId: target.id,
          deletedRole: target.role,
          deletedName: target.name,
          deletedByUserId: actor.id,
          reason,
          deletedAt: new Date(),
        },
      });

      await tx.user.delete({ where: { id: target.id } });

      await writeAudit(
        {
          actor,
          action: AuditAction.USER_PERMANENTLY_DELETED,
          entityType: 'User',
          entityId: target.id,
          before: {
            id: target.id,
            loginId: target.loginId,
            name: target.name,
            role: target.role,
            status: target.status,
          },
          after: {
            permanentlyDeleted: true,
            reservedLoginId: target.loginId,
          },
          reason,
          context: ctx,
        },
        tx,
      );

      return {
        deletedUserId: target.id,
        loginId: target.loginId,
        name: target.name,
        role: target.role,
      };
    });
  }
}
