import { Prisma, type CourseStatus, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { uuidParam } from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);

const courseTitleSchema = z.string().trim().min(1, 'Course title is required.').max(160);
const courseDescSchema = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null));
const courseStatusEnum = z.enum(['ACTIVE', 'INACTIVE', 'COMPLETED', 'ARCHIVED']);

const createCourseSchema = z
  .object({
    title: courseTitleSchema,
    subjectId: z.string().uuid('Select a valid subject.'),
    description: courseDescSchema,
  })
  .strict();

const updateCourseSchema = z
  .object({
    title: courseTitleSchema.optional(),
    subjectId: z.string().uuid('Select a valid subject.').optional(),
    description: courseDescSchema,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const changeCourseStatusSchema = z
  .object({
    status: courseStatusEnum,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const listCoursesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  subjectId: z.string().uuid().optional(),
  status: courseStatusEnum.optional(),
  q: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => (v ? v : undefined)),
  sortBy: z.enum(['createdAt', 'title']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

const courseInclude = {
  subject: true,
  batchCourses: {
    include: {
      batch: { select: { id: true, name: true, code: true, type: true, status: true } },
    },
  },
} satisfies Prisma.CourseInclude;

type CourseWithRelations = Prisma.CourseGetPayload<{ include: typeof courseInclude }>;

export function toCourseDto(c: CourseWithRelations) {
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    status: c.status,
    subject: {
      id: c.subject.id,
      name: c.subject.name,
      status: c.subject.status,
    },
    batches: c.batchCourses
      .map((bc) => bc.batch)
      .filter((b) => b.status !== 'ARCHIVED'),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export class CoursesService {
  constructor(private readonly prisma: PrismaClient) {}

  private async assertValidSubject(subjectId: string, tx: Prisma.TransactionClient | PrismaClient) {
    const sub = await tx.subject.findUnique({ where: { id: subjectId } });
    if (!sub || sub.status === 'ARCHIVED') {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected subject does not exist or is archived.');
    }
    return sub;
  }

  async create(
    actor: AuditActor & { id: string },
    input: z.infer<typeof createCourseSchema>,
    ctx: AuditContext,
  ): Promise<CourseWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertValidSubject(input.subjectId, tx);
      const course = await tx.course.create({
        data: {
          title: input.title,
          subjectId: input.subjectId,
          description: input.description ?? null,
          createdById: actor.id,
        },
        include: courseInclude,
      });
      await writeAudit(
        {
          actor,
          action: AuditAction.COURSE_CREATED,
          entityType: 'Course',
          entityId: course.id,
          after: { title: course.title, subjectId: course.subjectId, status: course.status },
          context: ctx,
        },
        tx,
      );
      return course;
    });
  }

  async list(q: z.infer<typeof listCoursesQuery>): Promise<{ items: CourseWithRelations[]; total: number }> {
    const where: Prisma.CourseWhereInput = {
      ...(q.subjectId ? { subjectId: q.subjectId } : {}),
      status: q.status ?? { not: 'ARCHIVED' },
      ...(q.q
        ? {
            OR: [
              { title: { contains: q.q, mode: 'insensitive' } },
              { description: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.course.findMany({
        where,
        include: courseInclude,
        orderBy: [{ [q.sortBy]: q.sortOrder }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.course.count({ where }),
    ]);
    return { items, total };
  }

  async get(id: string): Promise<CourseWithRelations> {
    const course = await this.prisma.course.findUnique({ where: { id }, include: courseInclude });
    if (!course) throw notFound('Course not found.');
    return course;
  }

  async update(
    actor: AuditActor,
    id: string,
    input: z.infer<typeof updateCourseSchema>,
    ctx: AuditContext,
  ): Promise<CourseWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.course.findUnique({ where: { id } });
      if (!before) throw notFound('Course not found.');
      if (input.subjectId) {
        await this.assertValidSubject(input.subjectId, tx);
      }
      const after = await tx.course.update({
        where: { id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.subjectId !== undefined ? { subjectId: input.subjectId } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        },
        include: courseInclude,
      });
      await writeAudit(
        {
          actor,
          action: AuditAction.COURSE_UPDATED,
          entityType: 'Course',
          entityId: id,
          before: { title: before.title, subjectId: before.subjectId, description: before.description },
          after: { title: after.title, subjectId: after.subjectId, description: after.description },
          context: ctx,
        },
        tx,
      );
      return after;
    });
  }

  async changeStatus(
    actor: AuditActor,
    id: string,
    status: CourseStatus,
    reason: string | undefined,
    ctx: AuditContext,
  ): Promise<CourseWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.course.findUnique({ where: { id } });
      if (!before) throw notFound('Course not found.');
      const after = await tx.course.update({
        where: { id },
        data: { status },
        include: courseInclude,
      });
      await writeAudit(
        {
          actor,
          action: AuditAction.COURSE_STATUS_CHANGED,
          entityType: 'Course',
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
}

function idParam(raw: unknown): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound('Course not found.');
  return parsed.data;
}

export function courseRoutes(deps: AppDeps): RouteDef[] {
  const svc = new CoursesService(deps.prisma);

  return [
    {
      method: 'post',
      path: '/admin/courses',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createCourseSchema.parse(req.body);
        const actor = { ...actorOf(req), id: req.auth!.user.id };
        const course = await svc.create(actor, body, auditContext(req));
        sendOk(res, toCourseDto(course), { status: 201, message: 'Course created.' });
      },
    },
    {
      method: 'get',
      path: '/admin/courses',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listCoursesQuery.parse(req.query);
        const { items, total } = await svc.list(q);
        sendOk(res, items.map(toCourseDto), { meta: { page: q.page, pageSize: q.pageSize, total } });
      },
    },
    {
      method: 'get',
      path: '/admin/courses/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const course = await svc.get(idParam(req.params.id));
        sendOk(res, toCourseDto(course));
      },
    },
    {
      method: 'patch',
      path: '/admin/courses/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateCourseSchema.parse(req.body);
        const course = await svc.update(actorOf(req), idParam(req.params.id), body, auditContext(req));
        sendOk(res, toCourseDto(course), { message: 'Course updated.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/courses/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = changeCourseStatusSchema.parse(req.body);
        const course = await svc.changeStatus(
          actorOf(req),
          idParam(req.params.id),
          body.status,
          body.reason,
          auditContext(req),
        );
        sendOk(res, toCourseDto(course), { message: 'Course status updated.' });
      },
    },
  ];
}
