import {
  Prisma,
  type BatchStatus,
  type BatchType,
  type ExamTrack,
  type PrismaClient,
} from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, conflict, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { uuidParam } from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);

const batchNameSchema = z.string().trim().min(1, 'Batch name is required.').max(120);
const batchCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._-]{2,32}$/, 'Batch code must be 2–32 characters: letters, numbers, dot, underscore or hyphen.');

const optionalString = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.')
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

const optionalDateSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  isoDateString.nullable().optional(),
);

const batchTypeEnum = z.enum(['NORMAL', 'RANKER']);
const examTrackEnum = z.enum(['BOARDS', 'JEE', 'NEET']);
const batchStatusEnum = z.enum(['ACTIVE', 'INACTIVE', 'COMPLETED', 'ARCHIVED']);

/**
 * D-08, D-11, D-16b, D-19, D-33:
 * - No batch capacity or seat limit.
 * - Batch type is NORMAL or RANKER.
 * - Batch examTrack is BOARDS, JEE or NEET (default BOARDS; Admin-only).
 * - Admin can assign teachers and link courses on creation and also later.
 */
const createBatchSchema = z
  .object({
    name: batchNameSchema,
    code: batchCodeSchema,
    type: batchTypeEnum.default('NORMAL'),
    examTrack: examTrackEnum.default('BOARDS'),
    academicYear: optionalString(32),
    description: optionalString(1000),
    startDate: optionalDateSchema,
    endDate: optionalDateSchema,
    courseIds: z.array(z.string().uuid()).max(50).optional(),
    teacherIds: z.array(z.string().uuid()).max(50).optional(),
  })
  .strict()
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    path: ['endDate'],
    message: 'End date cannot be earlier than start date.',
  });

const updateBatchSchema = z
  .object({
    name: batchNameSchema.optional(),
    code: batchCodeSchema.optional(),
    type: batchTypeEnum.optional(),
    examTrack: examTrackEnum.optional(),
    academicYear: optionalString(32),
    description: optionalString(1000),
    startDate: optionalDateSchema,
    endDate: optionalDateSchema,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const statusSchema = z
  .object({
    status: batchStatusEnum,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const addTeacherSchema = z.object({ teacherUserId: z.string().uuid('Select a valid teacher.') }).strict();
const addCourseSchema = z.object({ courseId: z.string().uuid('Select a valid course.') }).strict();
const enrolStudentInBatchSchema = z
  .object({
    studentUserId: z.string().uuid('Select a valid student.'),
    startDate: isoDateString.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const listBatchesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: batchStatusEnum.optional(),
  type: batchTypeEnum.optional(),
  examTrack: examTrackEnum.optional(),
  courseId: z.string().uuid().optional(),
  teacherUserId: z.string().uuid().optional(),
  q: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v ? v : undefined)),
  sortBy: z.enum(['createdAt', 'name', 'code']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const batchDetailInclude = {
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
  enrolments: {
    orderBy: [{ createdAt: 'desc' as const }],
    include: {
      student: {
        select: {
          id: true,
          loginId: true,
          name: true,
          email: true,
          phone: true,
          status: true,
          studentProfile: true,
        },
      },
    },
  },
} satisfies Prisma.BatchInclude;

export type BatchWithDetails = Prisma.BatchGetPayload<{ include: typeof batchDetailInclude }>;

const fmtDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function toBatchDto(b: BatchWithDetails) {
  const activeStudents = b.enrolments.filter(
    (e) => e.status === 'ACTIVE' && e.student.status !== 'ARCHIVED',
  );

  return {
    id: b.id,
    name: b.name,
    code: b.code,
    type: b.type,
    examTrack: b.examTrack,
    status: b.status,
    academicYear: b.academicYear,
    description: b.description,
    startDate: fmtDate(b.startDate),
    endDate: fmtDate(b.endDate),
    courses: b.batchCourses
      .map((bc) => ({
        id: bc.course.id,
        title: bc.course.title,
        status: bc.course.status,
        subject: { id: bc.course.subject.id, name: bc.course.subject.name },
      }))
      .filter((c) => c.status !== 'ARCHIVED'),
    teachers: b.batchTeachers
      .map((bt) => ({
        id: bt.teacher.id,
        loginId: bt.teacher.loginId,
        name: bt.teacher.name,
        status: bt.teacher.status,
        subject: bt.teacher.teacherProfile
          ? {
              id: bt.teacher.teacherProfile.subject.id,
              name: bt.teacher.teacherProfile.subject.name,
            }
          : null,
        assignedAt: bt.assignedAt.toISOString(),
      }))
      .filter((t) => t.status !== 'ARCHIVED'),
    activeStudentCount: activeStudents.length,
    activeStudents: activeStudents.map((e) => ({
      enrolmentId: e.id,
      studentUserId: e.student.id,
      loginId: e.student.loginId,
      name: e.student.name,
      email: e.student.email,
      phone: e.student.phone,
      status: e.student.status,
      guardianName: e.student.studentProfile?.guardianName ?? null,
      guardianPhone: e.student.studentProfile?.guardianPhone ?? null,
      startDate: fmtDate(e.startDate),
      reason: e.reason,
    })),
    enrolmentHistory: b.enrolments.map((e) => ({
      id: e.id,
      studentUserId: e.student.id,
      studentLoginId: e.student.loginId,
      studentName: e.student.name,
      status: e.status,
      startDate: fmtDate(e.startDate),
      endDate: fmtDate(e.endDate),
      reason: e.reason,
      endedReason: e.endedReason,
    })),
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export class BatchesService {
  constructor(private readonly prisma: PrismaClient) {}

  private async assertValidCourses(courseIds: string[], tx: Prisma.TransactionClient | PrismaClient) {
    const uniqueIds = [...new Set(courseIds)];
    if (uniqueIds.length === 0) return [];
    const found = await tx.course.findMany({
      where: { id: { in: uniqueIds }, status: { not: 'ARCHIVED' } },
      select: { id: true },
    });
    if (found.length !== uniqueIds.length) {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'One or more selected courses do not exist or are archived.');
    }
    return uniqueIds;
  }

  private async assertValidTeachers(teacherIds: string[], tx: Prisma.TransactionClient | PrismaClient) {
    const uniqueIds = [...new Set(teacherIds)];
    if (uniqueIds.length === 0) return [];
    const found = await tx.user.findMany({
      where: { id: { in: uniqueIds }, role: 'TEACHER', status: { not: 'ARCHIVED' } },
      select: { id: true },
    });
    if (found.length !== uniqueIds.length) {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'One or more selected teachers do not exist or are archived.');
    }
    return uniqueIds;
  }

  async create(
    actor: AuditActor & { id: string },
    input: z.infer<typeof createBatchSchema>,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const courseIds = await this.assertValidCourses(input.courseIds ?? [], tx);
        const teacherIds = await this.assertValidTeachers(input.teacherIds ?? [], tx);

        const batch = await tx.batch.create({
          data: {
            name: input.name,
            code: input.code,
            codeNormalized: input.code.trim().toLowerCase(),
            type: input.type as BatchType,
            examTrack: input.examTrack as ExamTrack,
            academicYear: input.academicYear ?? null,
            description: input.description ?? null,
            startDate: input.startDate ?? null,
            endDate: input.endDate ?? null,
            createdById: actor.id,
            ...(courseIds.length > 0
              ? {
                  batchCourses: {
                    create: courseIds.map((courseId) => ({ courseId })),
                  },
                }
              : {}),
            ...(teacherIds.length > 0
              ? {
                  batchTeachers: {
                    create: teacherIds.map((teacherUserId) => ({
                      teacherUserId,
                      assignedById: actor.id,
                    })),
                  },
                }
              : {}),
          },
          include: batchDetailInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.BATCH_CREATED,
            entityType: 'Batch',
            entityId: batch.id,
            after: {
              name: batch.name,
              code: batch.code,
              type: batch.type,
              examTrack: batch.examTrack,
              courseIds,
              teacherIds,
            },
            context: ctx,
          },
          tx,
        );
        return batch;
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict(ErrorCode.BATCH_CODE_TAKEN, 'A batch with this code already exists.');
      }
      throw e;
    }
  }

  async list(q: z.infer<typeof listBatchesQuery>): Promise<{ items: BatchWithDetails[]; total: number }> {
    const where: Prisma.BatchWhereInput = {
      status: q.status ?? { not: 'ARCHIVED' },
      ...(q.type ? { type: q.type } : {}),
      ...(q.examTrack ? { examTrack: q.examTrack } : {}),
      ...(q.courseId ? { batchCourses: { some: { courseId: q.courseId } } } : {}),
      ...(q.teacherUserId ? { batchTeachers: { some: { teacherUserId: q.teacherUserId } } } : {}),
      ...(q.q
        ? {
            OR: [
              { codeNormalized: { contains: q.q.toLowerCase() } },
              { name: { contains: q.q, mode: 'insensitive' } },
              { academicYear: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.batch.findMany({
        where,
        include: batchDetailInclude,
        orderBy: [{ [q.sortBy]: q.sortOrder }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.batch.count({ where }),
    ]);
    return { items, total };
  }

  async get(id: string): Promise<BatchWithDetails> {
    const batch = await this.prisma.batch.findUnique({
      where: { id },
      include: batchDetailInclude,
    });
    if (!batch) throw notFound('Batch not found.');
    return batch;
  }

  async update(
    actor: AuditActor,
    id: string,
    input: z.infer<typeof updateBatchSchema>,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.batch.findUnique({ where: { id } });
        if (!before) throw notFound('Batch not found.');

        const nextStart = input.startDate !== undefined ? input.startDate : before.startDate;
        const nextEnd = input.endDate !== undefined ? input.endDate : before.endDate;
        if (nextStart && nextEnd && nextEnd < nextStart) {
          throw badRequest(ErrorCode.VALIDATION_ERROR, 'End date cannot be earlier than start date.');
        }

        const after = await tx.batch.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.code !== undefined
              ? { code: input.code, codeNormalized: input.code.trim().toLowerCase() }
              : {}),
            ...(input.type !== undefined ? { type: input.type as BatchType } : {}),
            ...(input.examTrack !== undefined ? { examTrack: input.examTrack as ExamTrack } : {}),
            ...(input.academicYear !== undefined ? { academicYear: input.academicYear } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
            ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
          },
          include: batchDetailInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.BATCH_UPDATED,
            entityType: 'Batch',
            entityId: id,
            before: {
              name: before.name,
              code: before.code,
              type: before.type,
              examTrack: before.examTrack,
            },
            after: {
              name: after.name,
              code: after.code,
              type: after.type,
              examTrack: after.examTrack,
            },
            context: ctx,
          },
          tx,
        );
        return after;
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw conflict(ErrorCode.BATCH_CODE_TAKEN, 'A batch with this code already exists.');
      }
      throw e;
    }
  }

  async changeStatus(
    actor: AuditActor,
    id: string,
    status: BatchStatus,
    reason: string | undefined,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.batch.findUnique({ where: { id } });
      if (!before) throw notFound('Batch not found.');

      const after = await tx.batch.update({
        where: { id },
        data: { status },
        include: batchDetailInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.BATCH_STATUS_CHANGED,
          entityType: 'Batch',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status },
          reason: reason ?? null,
          context: ctx,
        },
        tx,
      );
      return after;
    });
  }

  /** D-08: Assign a teacher to an existing batch. */
  async addTeacher(
    actor: AuditActor & { id: string },
    batchId: string,
    teacherUserId: string,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({ where: { id: batchId } });
      if (!batch || batch.status === 'ARCHIVED') {
        throw badRequest(ErrorCode.INVALID_REFERENCE, 'Batch does not exist or is archived.');
      }
      await this.assertValidTeachers([teacherUserId], tx);

      await tx.batchTeacher.upsert({
        where: { batchId_teacherUserId: { batchId, teacherUserId } },
        create: { batchId, teacherUserId, assignedById: actor.id },
        update: {},
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.BATCH_TEACHER_ASSIGNED,
          entityType: 'Batch',
          entityId: batchId,
          after: { batchId, teacherUserId },
          context: ctx,
        },
        tx,
      );

      return tx.batch.findUniqueOrThrow({ where: { id: batchId }, include: batchDetailInclude });
    });
  }

  /** D-08: Remove a teacher from a batch. Removing a teacher never deletes past notes, classes or attendance records. */
  async removeTeacher(
    actor: AuditActor,
    batchId: string,
    teacherUserId: string,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({ where: { id: batchId } });
      if (!batch) throw notFound('Batch not found.');

      await tx.batchTeacher.deleteMany({
        where: { batchId, teacherUserId },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.BATCH_TEACHER_REMOVED,
          entityType: 'Batch',
          entityId: batchId,
          after: { batchId, teacherUserId },
          context: ctx,
        },
        tx,
      );

      return tx.batch.findUniqueOrThrow({ where: { id: batchId }, include: batchDetailInclude });
    });
  }

  /** Link a course to a batch (D-07). */
  async addCourse(
    actor: AuditActor,
    batchId: string,
    courseId: string,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({ where: { id: batchId } });
      if (!batch || batch.status === 'ARCHIVED') {
        throw badRequest(ErrorCode.INVALID_REFERENCE, 'Batch does not exist or is archived.');
      }
      await this.assertValidCourses([courseId], tx);

      await tx.batchCourse.upsert({
        where: { batchId_courseId: { batchId, courseId } },
        create: { batchId, courseId },
        update: {},
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.BATCH_COURSE_LINKED,
          entityType: 'Batch',
          entityId: batchId,
          after: { batchId, courseId },
          context: ctx,
        },
        tx,
      );

      return tx.batch.findUniqueOrThrow({ where: { id: batchId }, include: batchDetailInclude });
    });
  }

  async removeCourse(
    actor: AuditActor,
    batchId: string,
    courseId: string,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({ where: { id: batchId } });
      if (!batch) throw notFound('Batch not found.');

      await tx.batchCourse.deleteMany({
        where: { batchId, courseId },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.BATCH_COURSE_UNLINKED,
          entityType: 'Batch',
          entityId: batchId,
          after: { batchId, courseId },
          context: ctx,
        },
        tx,
      );

      return tx.batch.findUniqueOrThrow({ where: { id: batchId }, include: batchDetailInclude });
    });
  }

  /** Convenience endpoint: enrol a student directly from the Batch detail screen. */
  async enrolStudent(
    actor: AuditActor & { id: string },
    batchId: string,
    input: z.infer<typeof enrolStudentInBatchSchema>,
    ctx: AuditContext,
  ): Promise<BatchWithDetails> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const batch = await tx.batch.findUnique({ where: { id: batchId } });
        if (!batch || batch.status === 'ARCHIVED') {
          throw badRequest(ErrorCode.INVALID_REFERENCE, 'Batch does not exist or is archived.');
        }

        const student = await tx.user.findFirst({
          where: { id: input.studentUserId, role: 'STUDENT' },
        });
        if (!student || student.status === 'ARCHIVED') {
          throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected student does not exist or is archived.');
        }

        const existing = await tx.enrolment.findFirst({
          where: { studentUserId: input.studentUserId, batchId, status: 'ACTIVE' },
        });
        if (existing) {
          throw conflict(
            ErrorCode.DUPLICATE_ACTIVE_ENROLMENT,
            'This student already has an active enrolment in this batch.',
          );
        }

        const enrolment = await tx.enrolment.create({
          data: {
            studentUserId: input.studentUserId,
            batchId,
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
              studentUserId: input.studentUserId,
              batchId,
              status: 'ACTIVE',
              startDate: fmtDate(enrolment.startDate),
              reason: enrolment.reason,
            },
            reason: input.reason ?? null,
            context: ctx,
          },
          tx,
        );

        return tx.batch.findUniqueOrThrow({ where: { id: batchId }, include: batchDetailInclude });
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
}

function idParam(raw: unknown, label = 'Batch not found.'): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound(label);
  return parsed.data;
}

export function adminBatchRoutes(deps: AppDeps): RouteDef[] {
  const svc = new BatchesService(deps.prisma);

  return [
    {
      method: 'post',
      path: '/admin/batches',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createBatchSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const batch = await svc.create(actor, body, auditContext(req));
        sendOk(res, toBatchDto(batch), { status: 201, message: 'Batch created.' });
      },
    },
    {
      method: 'get',
      path: '/admin/batches',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listBatchesQuery.parse(req.query);
        const { items, total } = await svc.list(q);
        sendOk(res, items.map(toBatchDto), { meta: { page: q.page, pageSize: q.pageSize, total } });
      },
    },
    {
      method: 'get',
      path: '/admin/batches/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const batch = await svc.get(idParam(req.params.id));
        sendOk(res, toBatchDto(batch));
      },
    },
    {
      method: 'patch',
      path: '/admin/batches/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateBatchSchema.parse(req.body);
        const batch = await svc.update(actorOf(req), idParam(req.params.id), body, auditContext(req));
        sendOk(res, toBatchDto(batch), { message: 'Batch updated.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/batches/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = statusSchema.parse(req.body);
        const batch = await svc.changeStatus(
          actorOf(req),
          idParam(req.params.id),
          body.status,
          body.reason,
          auditContext(req),
        );
        sendOk(res, toBatchDto(batch), { message: 'Batch status updated.' });
      },
    },
    {
      method: 'post',
      path: '/admin/batches/:id/teachers',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = addTeacherSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const batch = await svc.addTeacher(actor, idParam(req.params.id), body.teacherUserId, auditContext(req));
        sendOk(res, toBatchDto(batch), { message: 'Teacher assigned to batch.' });
      },
    },
    {
      method: 'delete',
      path: '/admin/batches/:id/teachers/:teacherUserId',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const batch = await svc.removeTeacher(
          actorOf(req),
          idParam(req.params.id),
          idParam(req.params.teacherUserId, 'Teacher not found.'),
          auditContext(req),
        );
        sendOk(res, toBatchDto(batch), { message: 'Teacher removed from batch.' });
      },
    },
    {
      method: 'post',
      path: '/admin/batches/:id/courses',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = addCourseSchema.parse(req.body);
        const batch = await svc.addCourse(actorOf(req), idParam(req.params.id), body.courseId, auditContext(req));
        sendOk(res, toBatchDto(batch), { message: 'Course linked to batch.' });
      },
    },
    {
      method: 'delete',
      path: '/admin/batches/:id/courses/:courseId',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const batch = await svc.removeCourse(
          actorOf(req),
          idParam(req.params.id),
          idParam(req.params.courseId, 'Course not found.'),
          auditContext(req),
        );
        sendOk(res, toBatchDto(batch), { message: 'Course unlinked from batch.' });
      },
    },
    {
      method: 'post',
      path: '/admin/batches/:id/students',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = enrolStudentInBatchSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const batch = await svc.enrolStudent(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toBatchDto(batch), { status: 201, message: 'Student enrolled in batch.' });
      },
    },
  ];
}
