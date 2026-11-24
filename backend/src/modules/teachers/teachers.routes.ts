import { Prisma, type PrismaClient, type UserStatus } from '@prisma/client';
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
const qualificationSchema = z
  .string()
  .trim()
  .max(160)
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null));

/** D-08: Each teacher has ONE subject on their profile (set by Admin); can also be assigned to batches on creation. */
const createTeacherSchema = z
  .object({
    loginId: loginIdSchema,
    name: nameSchema,
    initialPassword: passwordFieldSchema,
    subjectId: z.string().uuid('Select a valid subject.'),
    qualification: qualificationSchema,
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    batchIds: z.array(z.string().uuid()).max(50).optional(),
  })
  .strict();

const updateTeacherSchema = z
  .object({
    loginId: loginIdSchema.optional(),
    name: nameSchema.optional(),
    subjectId: z.string().uuid('Select a valid subject.').optional(),
    qualification: qualificationSchema,
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const statusSchema = z
  .object({
    status: statusEnum,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const assignBatchesSchema = z
  .object({
    batchIds: z.array(z.string().uuid()).max(100),
  })
  .strict();

const listTeachersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: statusEnum.optional(),
  subjectId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
  q: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v ? v : undefined)),
  sortBy: z.enum(['createdAt', 'name', 'loginId']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

const teacherInclude = {
  teacherProfile: {
    include: { subject: true },
  },
  batchTeachers: {
    include: {
      batch: { select: { id: true, name: true, code: true, type: true, status: true } },
    },
  },
} satisfies Prisma.UserInclude;

type TeacherUser = Prisma.UserGetPayload<{ include: typeof teacherInclude }>;

export function toTeacherDto(u: TeacherUser) {
  return {
    id: u.id,
    role: u.role,
    status: u.status,
    loginId: u.loginId,
    name: u.name,
    email: u.email,
    phone: u.phone,
    mustChangePassword: u.mustChangePassword,
    subject: u.teacherProfile
      ? {
          id: u.teacherProfile.subject.id,
          name: u.teacherProfile.subject.name,
          status: u.teacherProfile.subject.status,
        }
      : null,
    qualification: u.teacherProfile?.qualification ?? null,
    assignedBatches: u.batchTeachers
      .map((bt) => bt.batch)
      .filter((b) => b.status !== 'ARCHIVED'),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    archivedAt: u.archivedAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export class TeachersService {
  constructor(private readonly prisma: PrismaClient) {}

  private async assertValidSubject(subjectId: string, tx: Prisma.TransactionClient | PrismaClient) {
    const sub = await tx.subject.findUnique({ where: { id: subjectId } });
    if (!sub || sub.status === 'ARCHIVED') {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected subject does not exist or is archived.');
    }
    return sub;
  }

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
    input: z.infer<typeof createTeacherSchema>,
    ctx: AuditContext,
  ): Promise<TeacherUser> {
    assertPasswordAcceptable(input.initialPassword, input.loginId);
    const passwordHash = await hashPassword(input.initialPassword);
    const loginIdNormalized = normalizeLoginId(input.loginId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await assertLoginIdNotReserved(tx, loginIdNormalized);
        await this.assertValidSubject(input.subjectId, tx);
        const batchIds = await this.assertValidBatches(input.batchIds ?? [], tx);

        const created = await tx.user.create({
          data: {
            role: 'TEACHER',
            loginId: input.loginId,
            loginIdNormalized,
            name: input.name,
            email: input.email ?? null,
            phone: input.phone ?? null,
            passwordHash,
            mustChangePassword: true,
            createdById: actor.id,
            teacherProfile: {
              create: {
                subjectId: input.subjectId,
                qualification: input.qualification ?? null,
              },
            },
            ...(batchIds.length > 0
              ? {
                  batchTeachers: {
                    create: batchIds.map((batchId) => ({
                      batchId,
                      assignedById: actor.id,
                    })),
                  },
                }
              : {}),
          },
          include: teacherInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.TEACHER_CREATED,
            entityType: 'User',
            entityId: created.id,
            after: {
              loginId: created.loginId,
              name: created.name,
              subjectId: input.subjectId,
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

  async list(q: z.infer<typeof listTeachersQuery>): Promise<{ items: TeacherUser[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      role: 'TEACHER',
      status: q.status ?? { not: 'ARCHIVED' },
      ...(q.subjectId ? { teacherProfile: { subjectId: q.subjectId } } : {}),
      ...(q.batchId ? { batchTeachers: { some: { batchId: q.batchId } } } : {}),
      ...(q.q
        ? {
            OR: [
              { loginIdNormalized: { contains: q.q.toLowerCase() } },
              { name: { contains: q.q, mode: 'insensitive' } },
              { email: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: teacherInclude,
        orderBy: [{ [q.sortBy]: q.sortOrder }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }

  async get(id: string): Promise<TeacherUser> {
    const user = await this.prisma.user.findFirst({
      where: { id, role: 'TEACHER' },
      include: teacherInclude,
    });
    if (!user) throw notFound('Teacher not found.');
    return user;
  }

  async update(
    actor: AuditActor,
    id: string,
    input: z.infer<typeof updateTeacherSchema>,
    ctx: AuditContext,
  ): Promise<TeacherUser> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.user.findFirst({
          where: { id, role: 'TEACHER' },
          include: teacherInclude,
        });
        if (!before) throw notFound('Teacher not found.');

        if (input.subjectId) {
          await this.assertValidSubject(input.subjectId, tx);
        }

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

        if (input.subjectId !== undefined || input.qualification !== undefined) {
          if (before.teacherProfile) {
            userUpdate.teacherProfile = {
              update: {
                ...(input.subjectId !== undefined ? { subjectId: input.subjectId } : {}),
                ...(input.qualification !== undefined ? { qualification: input.qualification } : {}),
              },
            };
          } else if (input.subjectId) {
            userUpdate.teacherProfile = {
              create: {
                subjectId: input.subjectId,
                qualification: input.qualification ?? null,
              },
            };
          }
        }

        const after = await tx.user.update({
          where: { id },
          data: userUpdate,
          include: teacherInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.TEACHER_UPDATED,
            entityType: 'User',
            entityId: id,
            before: {
              loginId: before.loginId,
              name: before.name,
              subjectId: before.teacherProfile?.subjectId ?? null,
              qualification: before.teacherProfile?.qualification ?? null,
            },
            after: {
              loginId: after.loginId,
              name: after.name,
              subjectId: after.teacherProfile?.subjectId ?? null,
              qualification: after.teacherProfile?.qualification ?? null,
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

  async changeStatus(
    actor: AuditActor,
    id: string,
    status: UserStatus,
    reason: string | undefined,
    ctx: AuditContext,
  ): Promise<TeacherUser> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findFirst({ where: { id, role: 'TEACHER' } });
      if (!before) throw notFound('Teacher not found.');

      const after = await tx.user.update({
        where: { id },
        data: {
          status,
          archivedAt: status === 'ARCHIVED' ? now : null,
        },
        include: teacherInclude,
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
          action: AuditAction.TEACHER_STATUS_CHANGED,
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

  /** Replace the teacher's batch assignments with the supplied list (D-08). Removing a teacher from a batch never deletes past records. */
  async setAssignedBatches(
    actor: AuditActor & { id: string },
    teacherUserId: string,
    batchIdsRaw: string[],
    ctx: AuditContext,
  ): Promise<TeacherUser> {
    return this.prisma.$transaction(async (tx) => {
      const teacher = await tx.user.findFirst({
        where: { id: teacherUserId, role: 'TEACHER' },
        include: { batchTeachers: true },
      });
      if (!teacher) throw notFound('Teacher not found.');

      const batchIds = await this.assertValidBatches(batchIdsRaw, tx);
      const beforeIds = teacher.batchTeachers.map((bt) => bt.batchId);

      await tx.batchTeacher.deleteMany({
        where: {
          teacherUserId,
          batchId: { notIn: batchIds },
        },
      });

      const toAdd = batchIds.filter((bId) => !beforeIds.includes(bId));
      if (toAdd.length > 0) {
        await tx.batchTeacher.createMany({
          data: toAdd.map((batchId) => ({
            batchId,
            teacherUserId,
            assignedById: actor.id,
          })),
          skipDuplicates: true,
        });
      }

      await writeAudit(
        {
          actor,
          action: AuditAction.BATCH_TEACHER_ASSIGNED,
          entityType: 'User',
          entityId: teacherUserId,
          before: { batchIds: beforeIds },
          after: { batchIds },
          context: ctx,
        },
        tx,
      );

      const updated = await tx.user.findUniqueOrThrow({
        where: { id: teacherUserId },
        include: teacherInclude,
      });
      return updated;
    });
  }
}

function idParam(raw: unknown): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound('Teacher not found.');
  return parsed.data;
}

export function adminTeacherRoutes(deps: AppDeps): RouteDef[] {
  const svc = new TeachersService(deps.prisma);
  const usersSvc = new UsersService(deps.prisma);

  return [
    {
      method: 'post',
      path: '/admin/teachers',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createTeacherSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const teacher = await svc.create(actor, body, auditContext(req));
        sendOk(res, toTeacherDto(teacher), { status: 201, message: 'Teacher account created.' });
      },
    },
    {
      method: 'get',
      path: '/admin/teachers',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listTeachersQuery.parse(req.query);
        const { items, total } = await svc.list(q);
        sendOk(res, items.map(toTeacherDto), { meta: { page: q.page, pageSize: q.pageSize, total } });
      },
    },
    {
      method: 'get',
      path: '/admin/teachers/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const teacher = await svc.get(idParam(req.params.id));
        sendOk(res, toTeacherDto(teacher));
      },
    },
    {
      method: 'patch',
      path: '/admin/teachers/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateTeacherSchema.parse(req.body);
        const teacher = await svc.update(actorOf(req), idParam(req.params.id), body, auditContext(req));
        sendOk(res, toTeacherDto(teacher), { message: 'Teacher profile updated.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/teachers/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = statusSchema.parse(req.body);
        const teacher = await svc.changeStatus(
          actorOf(req),
          idParam(req.params.id),
          body.status,
          body.reason,
          auditContext(req),
        );
        sendOk(res, toTeacherDto(teacher), { message: 'Teacher status updated.' });
      },
    },
    {
      method: 'post',
      path: '/admin/teachers/:id/assign-batches',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = assignBatchesSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const teacher = await svc.setAssignedBatches(actor, idParam(req.params.id), body.batchIds, auditContext(req));
        sendOk(res, toTeacherDto(teacher), { message: 'Teacher batch assignments updated.' });
      },
    },
    {
      method: 'delete',
      path: '/admin/teachers/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = permanentDeleteSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const result = await usersSvc.permanentDelete(
          actor,
          idParam(req.params.id),
          body,
          auditContext(req),
          'TEACHER',
        );
        sendOk(res, result, {
          message: `Teacher "${result.loginId}" permanently deleted and ID reserved.`,
        });
      },
    },
  ];
}
