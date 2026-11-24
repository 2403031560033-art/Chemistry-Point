import {
  Prisma,
  type EnrolmentStatus,
  type PrismaClient,
  type UserStatus,
} from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, conflict, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { assertPasswordAcceptable, hashPassword } from '../../lib/password.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { permanentDeleteSchema } from '../users/users.routes.js';
import { UsersService, assertLoginIdNotReserved } from '../users/users.service.js';
import {
  loginIdSchema,
  nameSchema,
  normalizeLoginId,
  optionalEmailSchema,
  optionalPhoneSchema,
  passwordFieldSchema,
  uuidParam,
} from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);

const statusEnum = z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']);
const enrolmentStatusEnum = z.enum(['ACTIVE', 'COMPLETED', 'DROPPED']);

const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

const optionalDateSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  isoDateString.nullable().optional(),
);

const optionalGuardianNameSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().trim().max(120).nullable().optional(),
);

const optionalNotesSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().trim().max(500).nullable().optional(),
);

/** D-07: Courses come from batches, never stored directly on student. */
const createStudentSchema = z
  .object({
    loginId: loginIdSchema,
    name: nameSchema,
    initialPassword: passwordFieldSchema,
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    guardianName: optionalGuardianNameSchema,
    guardianPhone: optionalPhoneSchema,
    dateOfJoining: optionalDateSchema,
    notes: optionalNotesSchema,
    batchIds: z.array(z.string().uuid()).max(50).optional(),
  })
  .strict();

const updateStudentSchema = z
  .object({
    loginId: loginIdSchema.optional(),
    name: nameSchema.optional(),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    guardianName: optionalGuardianNameSchema,
    guardianPhone: optionalPhoneSchema,
    dateOfJoining: optionalDateSchema,
    notes: optionalNotesSchema,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const statusSchema = z
  .object({
    status: statusEnum,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const createEnrolmentSchema = z
  .object({
    batchId: z.string().uuid('Select a valid batch.'),
    startDate: isoDateString.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const updateEnrolmentStatusSchema = z
  .object({
    status: z.enum(['COMPLETED', 'DROPPED']),
    endDate: isoDateString.optional(),
    endedReason: z.string().trim().min(1, 'Reason is required when ending an enrolment.').max(500),
  })
  .strict();

/** D-11: Moving a student between batches = end old enrolment + create new one with date and reason. */
const transferEnrolmentSchema = z
  .object({
    fromEnrolmentId: z.string().uuid('Select the existing active enrolment to end.'),
    toBatchId: z.string().uuid('Select the target batch.'),
    endStatus: z.enum(['COMPLETED', 'DROPPED']).default('COMPLETED'),
    date: isoDateString.optional(),
    reason: z.string().trim().min(1, 'Reason is required for batch transfer.').max(500),
  })
  .strict();

const listStudentsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: statusEnum.optional(),
  batchId: z.string().uuid().optional(),
  enrolmentStatus: enrolmentStatusEnum.optional(),
  q: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v ? v : undefined)),
  sortBy: z.enum(['createdAt', 'name', 'loginId']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const studentDetailInclude = {
  studentProfile: true,
  enrolments: {
    orderBy: [{ createdAt: 'desc' as const }],
    include: {
      batch: {
        include: {
          batchCourses: {
            include: {
              course: {
                include: { subject: true },
              },
            },
          },
          batchTeachers: {
            include: {
              teacher: {
                select: {
                  id: true,
                  loginId: true,
                  name: true,
                  status: true,
                  teacherProfile: { include: { subject: true } },
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.UserInclude;

export type StudentWithDetails = Prisma.UserGetPayload<{ include: typeof studentDetailInclude }>;

const fmtDateOnly = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function toStudentDto(u: StudentWithDetails) {
  const activeEnrolments = u.enrolments.filter(
    (e) => e.status === 'ACTIVE' && e.batch.status !== 'ARCHIVED',
  );

  // D-07: Courses derived from the student's active batches (deduplicated).
  const courseMap = new Map<
    string,
    {
      id: string;
      title: string;
      description: string | null;
      status: string;
      subject: { id: string; name: string };
      fromBatches: Array<{ id: string; name: string; code: string; type: string }>;
    }
  >();

  for (const enr of activeEnrolments) {
    for (const bc of enr.batch.batchCourses) {
      if (bc.course.status === 'ARCHIVED') continue;
      const existing = courseMap.get(bc.course.id);
      const batchRef = {
        id: enr.batch.id,
        name: enr.batch.name,
        code: enr.batch.code,
        type: enr.batch.type,
      };
      if (existing) {
        existing.fromBatches.push(batchRef);
      } else {
        courseMap.set(bc.course.id, {
          id: bc.course.id,
          title: bc.course.title,
          description: bc.course.description,
          status: bc.course.status,
          subject: { id: bc.course.subject.id, name: bc.course.subject.name },
          fromBatches: [batchRef],
        });
      }
    }
  }

  return {
    id: u.id,
    role: u.role,
    status: u.status,
    loginId: u.loginId,
    name: u.name,
    email: u.email,
    phone: u.phone,
    mustChangePassword: u.mustChangePassword,
    guardianName: u.studentProfile?.guardianName ?? null,
    guardianPhone: u.studentProfile?.guardianPhone ?? null,
    dateOfJoining: fmtDateOnly(u.studentProfile?.dateOfJoining),
    notes: u.studentProfile?.notes ?? null,
    activeBatches: activeEnrolments.map((e) => ({
      enrolmentId: e.id,
      batchId: e.batch.id,
      name: e.batch.name,
      code: e.batch.code,
      type: e.batch.type,
      status: e.batch.status,
      startDate: fmtDateOnly(e.startDate),
    })),
    enrolmentHistory: u.enrolments.map((e) => ({
      id: e.id,
      batchId: e.batch.id,
      batchName: e.batch.name,
      batchCode: e.batch.code,
      batchType: e.batch.type,
      batchStatus: e.batch.status,
      status: e.status,
      startDate: fmtDateOnly(e.startDate),
      endDate: fmtDateOnly(e.endDate),
      reason: e.reason,
      endedReason: e.endedReason,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
    })),
    derivedCourses: [...courseMap.values()],
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    archivedAt: u.archivedAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export class StudentsService {
  constructor(private readonly prisma: PrismaClient) {}

  private async assertValidBatches(batchIds: string[], tx: Prisma.TransactionClient | PrismaClient) {
    const uniqueIds = [...new Set(batchIds)];
    if (uniqueIds.length === 0) return [];
    const found = await tx.batch.findMany({
      where: { id: { in: uniqueIds }, status: { not: 'ARCHIVED' } },
      select: { id: true },
    });
    if (found.length !== uniqueIds.length) {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'One or more selected batches do not exist or are archived.');
    }
    return uniqueIds;
  }

  async create(
    actor: AuditActor & { id: string },
    input: z.infer<typeof createStudentSchema>,
    ctx: AuditContext,
  ): Promise<StudentWithDetails> {
    assertPasswordAcceptable(input.initialPassword, input.loginId);
    const passwordHash = await hashPassword(input.initialPassword);
    const loginIdNormalized = normalizeLoginId(input.loginId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await assertLoginIdNotReserved(tx, loginIdNormalized);
        const batchIds = await this.assertValidBatches(input.batchIds ?? [], tx);
        const startDate = input.dateOfJoining ?? new Date();

        const created = await tx.user.create({
          data: {
            role: 'STUDENT',
            loginId: input.loginId,
            loginIdNormalized,
            name: input.name,
            email: input.email ?? null,
            phone: input.phone ?? null,
            passwordHash,
            mustChangePassword: true,
            createdById: actor.id,
            studentProfile: {
              create: {
                guardianName: input.guardianName ?? null,
                guardianPhone: input.guardianPhone ?? null,
                dateOfJoining: input.dateOfJoining ?? null,
                notes: input.notes ?? null,
              },
            },
            ...(batchIds.length > 0
              ? {
                  enrolments: {
                    create: batchIds.map((batchId) => ({
                      batchId,
                      status: 'ACTIVE',
                      startDate,
                      reason: 'Initial enrolment',
                      assignedById: actor.id,
                    })),
                  },
                }
              : {}),
          },
          include: studentDetailInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.STUDENT_CREATED,
            entityType: 'User',
            entityId: created.id,
            after: {
              loginId: created.loginId,
              name: created.name,
              batchIds,
            },
            context: ctx,
          },
          tx,
        );
        return created;
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict(ErrorCode.LOGIN_ID_TAKEN, 'This ID is already in use (IDs are never reused). Choose another.');
      }
      throw e;
    }
  }

  async list(q: z.infer<typeof listStudentsQuery>): Promise<{ items: StudentWithDetails[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      role: 'STUDENT',
      status: q.status ?? { not: 'ARCHIVED' },
      ...(q.batchId || q.enrolmentStatus
        ? {
            enrolments: {
              some: {
                ...(q.batchId ? { batchId: q.batchId } : {}),
                status: q.enrolmentStatus ?? 'ACTIVE',
              },
            },
          }
        : {}),
      ...(q.q
        ? {
            OR: [
              { loginIdNormalized: { contains: q.q.toLowerCase() } },
              { name: { contains: q.q, mode: 'insensitive' } },
              { email: { contains: q.q, mode: 'insensitive' } },
              { studentProfile: { guardianName: { contains: q.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: studentDetailInclude,
        orderBy: [{ [q.sortBy]: q.sortOrder }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }

  async get(id: string): Promise<StudentWithDetails> {
    const user = await this.prisma.user.findFirst({
      where: { id, role: 'STUDENT' },
      include: studentDetailInclude,
    });
    if (!user) throw notFound('Student not found.');
    return user;
  }

  async update(
    actor: AuditActor,
    id: string,
    input: z.infer<typeof updateStudentSchema>,
    ctx: AuditContext,
  ): Promise<StudentWithDetails> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.user.findFirst({
          where: { id, role: 'STUDENT' },
          include: studentDetailInclude,
        });
        if (!before) throw notFound('Student not found.');

        const userUpdate: Prisma.UserUpdateInput = {};
        if (input.name !== undefined) userUpdate.name = input.name;
        if (input.email !== undefined) userUpdate.email = input.email;
        if (input.phone !== undefined) userUpdate.phone = input.phone;
        if (input.loginId !== undefined && input.loginId !== before.loginId) {
          const nextNorm = normalizeLoginId(input.loginId);
          await assertLoginIdNotReserved(tx, nextNorm);
          userUpdate.loginId = input.loginId;
          userUpdate.loginIdNormalized = nextNorm;
        }

        const profileFieldsProvided =
          input.guardianName !== undefined ||
          input.guardianPhone !== undefined ||
          input.dateOfJoining !== undefined ||
          input.notes !== undefined;

        if (profileFieldsProvided) {
          const profData = {
            ...(input.guardianName !== undefined ? { guardianName: input.guardianName } : {}),
            ...(input.guardianPhone !== undefined ? { guardianPhone: input.guardianPhone } : {}),
            ...(input.dateOfJoining !== undefined ? { dateOfJoining: input.dateOfJoining } : {}),
            ...(input.notes !== undefined ? { notes: input.notes } : {}),
          };
          userUpdate.studentProfile = before.studentProfile
            ? { update: profData }
            : { create: profData };
        }

        const after = await tx.user.update({
          where: { id },
          data: userUpdate,
          include: studentDetailInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.STUDENT_UPDATED,
            entityType: 'User',
            entityId: id,
            before: {
              loginId: before.loginId,
              name: before.name,
              guardianName: before.studentProfile?.guardianName ?? null,
              guardianPhone: before.studentProfile?.guardianPhone ?? null,
            },
            after: {
              loginId: after.loginId,
              name: after.name,
              guardianName: after.studentProfile?.guardianName ?? null,
              guardianPhone: after.studentProfile?.guardianPhone ?? null,
            },
            context: ctx,
          },
          tx,
        );
        return after;
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict(ErrorCode.LOGIN_ID_TAKEN, 'This ID is already in use (IDs are never reused). Choose another.');
      }
      throw e;
    }
  }

  /** D-10 & D-50: No permanent delete in Phase 2. "Delete" means ARCHIVE. */
  async changeStatus(
    actor: AuditActor,
    id: string,
    status: UserStatus,
    reason: string | undefined,
    ctx: AuditContext,
  ): Promise<StudentWithDetails> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findFirst({ where: { id, role: 'STUDENT' } });
      if (!before) throw notFound('Student not found.');

      const after = await tx.user.update({
        where: { id },
        data: {
          status,
          archivedAt: status === 'ARCHIVED' ? now : null,
        },
        include: studentDetailInclude,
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
          action: AuditAction.STUDENT_STATUS_CHANGED,
          entityType: 'User',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status, sessionsRevoked },
          reason: reason ?? null,
          context: ctx,
        },
        tx,
      );
      return after;
    });
  }

  /**
   * D-09 & D-11: Enrol a student in a batch.
   * Student can hold many active enrolments across different batches,
   * but cannot hold two ACTIVE enrolments in the SAME batch.
   */
  async enrolInBatch(
    actor: AuditActor & { id: string },
    studentUserId: string,
    input: z.infer<typeof createEnrolmentSchema>,
    ctx: AuditContext,
  ): Promise<StudentWithDetails> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const student = await tx.user.findFirst({ where: { id: studentUserId, role: 'STUDENT' } });
        if (!student) throw notFound('Student not found.');
        if (student.status === 'ARCHIVED') {
          throw badRequest(ErrorCode.INVALID_REFERENCE, 'Cannot enrol an archived student.');
        }

        const batch = await tx.batch.findUnique({ where: { id: input.batchId } });
        if (!batch || batch.status === 'ARCHIVED') {
          throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected batch does not exist or is archived.');
        }

        const existingActive = await tx.enrolment.findFirst({
          where: {
            studentUserId,
            batchId: input.batchId,
            status: 'ACTIVE',
          },
        });
        if (existingActive) {
          throw conflict(
            ErrorCode.DUPLICATE_ACTIVE_ENROLMENT,
            'This student already has an active enrolment in this batch.',
          );
        }

        const enrolment = await tx.enrolment.create({
          data: {
            studentUserId,
            batchId: input.batchId,
            status: 'ACTIVE',
            startDate: input.startDate ?? new Date(),
            reason: input.reason ?? null,
            assignedById: actor.id,
          },
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.ENROLMENT_CREATED,
            entityType: 'Enrolment',
            entityId: enrolment.id,
            after: {
              studentUserId,
              batchId: input.batchId,
              status: 'ACTIVE',
              startDate: fmtDateOnly(enrolment.startDate),
              reason: enrolment.reason,
            },
            reason: input.reason ?? null,
            context: ctx,
          },
          tx,
        );

        return tx.user.findUniqueOrThrow({
          where: { id: studentUserId },
          include: studentDetailInclude,
        });
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict(
          ErrorCode.DUPLICATE_ACTIVE_ENROLMENT,
          'This student already has an active enrolment in this batch.',
        );
      }
      throw e;
    }
  }

  /** D-11: End an active enrolment (mark COMPLETED or DROPPED) with date and reason; preserve full history. */
  async endEnrolment(
    actor: AuditActor & { id: string },
    studentUserId: string,
    enrolmentId: string,
    input: z.infer<typeof updateEnrolmentStatusSchema>,
    ctx: AuditContext,
  ): Promise<StudentWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const enr = await tx.enrolment.findFirst({
        where: { id: enrolmentId, studentUserId },
      });
      if (!enr) throw notFound('Enrolment record not found.');
      if (enr.status !== 'ACTIVE') {
        throw conflict(ErrorCode.CONFLICT, `This enrolment is already ${enr.status}.`);
      }

      const endDate = input.endDate ?? new Date();
      const updated = await tx.enrolment.update({
        where: { id: enrolmentId },
        data: {
          status: input.status as EnrolmentStatus,
          endDate,
          endedReason: input.endedReason,
          endedById: actor.id,
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ENROLMENT_STATUS_CHANGED,
          entityType: 'Enrolment',
          entityId: enrolmentId,
          before: { status: enr.status, endDate: fmtDateOnly(enr.endDate) },
          after: {
            status: updated.status,
            endDate: fmtDateOnly(updated.endDate),
            endedReason: updated.endedReason,
          },
          reason: input.endedReason,
          context: ctx,
        },
        tx,
      );

      return tx.user.findUniqueOrThrow({
        where: { id: studentUserId },
        include: studentDetailInclude,
      });
    });
  }

  /**
   * D-11: Move a student between batches in one atomic transaction:
   * ends the old active enrolment (COMPLETED or DROPPED) with date + reason,
   * and creates a new ACTIVE enrolment in the target batch with date + reason.
   */
  async transferBatch(
    actor: AuditActor & { id: string },
    studentUserId: string,
    input: z.infer<typeof transferEnrolmentSchema>,
    ctx: AuditContext,
  ): Promise<StudentWithDetails> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const oldEnr = await tx.enrolment.findFirst({
          where: { id: input.fromEnrolmentId, studentUserId },
        });
        if (!oldEnr) throw notFound('Source enrolment not found.');
        if (oldEnr.status !== 'ACTIVE') {
          throw conflict(ErrorCode.CONFLICT, 'Only an ACTIVE enrolment can be transferred.');
        }
        if (oldEnr.batchId === input.toBatchId) {
          throw badRequest(ErrorCode.INVALID_REFERENCE, 'Target batch must be different from the current batch.');
        }

        const targetBatch = await tx.batch.findUnique({ where: { id: input.toBatchId } });
        if (!targetBatch || targetBatch.status === 'ARCHIVED') {
          throw badRequest(ErrorCode.INVALID_REFERENCE, 'Target batch does not exist or is archived.');
        }

        const duplicateInTarget = await tx.enrolment.findFirst({
          where: { studentUserId, batchId: input.toBatchId, status: 'ACTIVE' },
        });
        if (duplicateInTarget) {
          throw conflict(
            ErrorCode.DUPLICATE_ACTIVE_ENROLMENT,
            'This student already has an active enrolment in the target batch.',
          );
        }

        const transferDate = input.date ?? new Date();

        await tx.enrolment.update({
          where: { id: oldEnr.id },
          data: {
            status: input.endStatus,
            endDate: transferDate,
            endedReason: input.reason,
            endedById: actor.id,
          },
        });

        const newEnr = await tx.enrolment.create({
          data: {
            studentUserId,
            batchId: input.toBatchId,
            status: 'ACTIVE',
            startDate: transferDate,
            reason: input.reason,
            assignedById: actor.id,
          },
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.ENROLMENT_TRANSFERRED,
            entityType: 'Enrolment',
            entityId: newEnr.id,
            before: { fromEnrolmentId: oldEnr.id, fromBatchId: oldEnr.batchId },
            after: {
              toEnrolmentId: newEnr.id,
              toBatchId: input.toBatchId,
              endStatus: input.endStatus,
              date: fmtDateOnly(transferDate),
            },
            reason: input.reason,
            context: ctx,
          },
          tx,
        );

        return tx.user.findUniqueOrThrow({
          where: { id: studentUserId },
          include: studentDetailInclude,
        });
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict(
          ErrorCode.DUPLICATE_ACTIVE_ENROLMENT,
          'This student already has an active enrolment in the target batch.',
        );
      }
      throw e;
    }
  }
}

function idParam(raw: unknown, label = 'Student not found.'): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound(label);
  return parsed.data;
}

export function adminStudentRoutes(deps: AppDeps): RouteDef[] {
  const svc = new StudentsService(deps.prisma);
  const usersSvc = new UsersService(deps.prisma);

  return [
    {
      method: 'post',
      path: '/admin/students',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createStudentSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const student = await svc.create(actor, body, auditContext(req));
        sendOk(res, toStudentDto(student), { status: 201, message: 'Student account created.' });
      },
    },
    {
      method: 'get',
      path: '/admin/students',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listStudentsQuery.parse(req.query);
        const { items, total } = await svc.list(q);
        sendOk(res, items.map(toStudentDto), { meta: { page: q.page, pageSize: q.pageSize, total } });
      },
    },
    {
      method: 'get',
      path: '/admin/students/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const student = await svc.get(idParam(req.params.id));
        sendOk(res, toStudentDto(student));
      },
    },
    {
      method: 'patch',
      path: '/admin/students/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateStudentSchema.parse(req.body);
        const student = await svc.update(actorOf(req), idParam(req.params.id), body, auditContext(req));
        sendOk(res, toStudentDto(student), { message: 'Student profile updated.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/students/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = statusSchema.parse(req.body);
        const student = await svc.changeStatus(
          actorOf(req),
          idParam(req.params.id),
          body.status,
          body.reason,
          auditContext(req),
        );
        sendOk(res, toStudentDto(student), { message: 'Student status updated.' });
      },
    },
    {
      method: 'post',
      path: '/admin/students/:id/enrolments',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createEnrolmentSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const student = await svc.enrolInBatch(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toStudentDto(student), { status: 201, message: 'Student enrolled in batch.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/students/:id/enrolments/:enrolmentId',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateEnrolmentStatusSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const student = await svc.endEnrolment(
          actor,
          idParam(req.params.id),
          idParam(req.params.enrolmentId, 'Enrolment not found.'),
          body,
          auditContext(req),
        );
        sendOk(res, toStudentDto(student), { message: 'Enrolment updated.' });
      },
    },
    {
      method: 'post',
      path: '/admin/students/:id/enrolments/transfer',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = transferEnrolmentSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const student = await svc.transferBatch(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toStudentDto(student), { message: 'Student transferred to new batch.' });
      },
    },
    {
      method: 'delete',
      path: '/admin/students/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = permanentDeleteSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const result = await usersSvc.permanentDelete(
          actor,
          idParam(req.params.id),
          body,
          auditContext(req),
          'STUDENT',
        );
        sendOk(res, result, {
          message: `Student "${result.loginId}" permanently deleted and ID reserved.`,
        });
      },
    },
  ];
}
