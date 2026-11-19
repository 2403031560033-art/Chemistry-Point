import { Prisma, type PrismaClient, type Subject, type SubjectStatus } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, conflict, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { uuidParam } from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);

const subjectNameSchema = z.string().trim().min(1, 'Subject name is required.').max(80);
const subjectStatusEnum = z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']);

const createSubjectSchema = z.object({ name: subjectNameSchema }).strict();
const updateSubjectSchema = z.object({ name: subjectNameSchema }).strict();
const changeSubjectStatusSchema = z
  .object({
    status: subjectStatusEnum,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const listSubjectsQuery = z.object({
  status: subjectStatusEnum.optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export function toSubjectDto(s: Subject) {
  return {
    id: s.id,
    name: s.name,
    status: s.status,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}
export type SubjectDto = ReturnType<typeof toSubjectDto>;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export class SubjectsService {
  constructor(private readonly prisma: PrismaClient) {}

  async create(actor: AuditActor, name: string, ctx: AuditContext): Promise<Subject> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const subject = await tx.subject.create({
          data: { name, nameNormalized: name.trim().toLowerCase() },
        });
        await writeAudit(
          {
            actor,
            action: AuditAction.SUBJECT_CREATED,
            entityType: 'Subject',
            entityId: subject.id,
            after: { name: subject.name, status: subject.status },
            context: ctx,
          },
          tx,
        );
        return subject;
      });
    } catch (e) {
      if (isUnique(e)) throw conflict(ErrorCode.SUBJECT_NAME_TAKEN, 'A subject with this name already exists.');
      throw e;
    }
  }

  async list(opts: { status?: SubjectStatus; includeArchived?: boolean }): Promise<Subject[]> {
    return this.prisma.subject.findMany({
      where: opts.status
        ? { status: opts.status }
        : opts.includeArchived
          ? {}
          : { status: { not: 'ARCHIVED' } },
      orderBy: [{ name: 'asc' }],
    });
  }

  async update(actor: AuditActor, id: string, name: string, ctx: AuditContext): Promise<Subject> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.subject.findUnique({ where: { id } });
        if (!before) throw notFound('Subject not found.');
        const after = await tx.subject.update({
          where: { id },
          data: { name, nameNormalized: name.trim().toLowerCase() },
        });
        await writeAudit(
          {
            actor,
            action: AuditAction.SUBJECT_UPDATED,
            entityType: 'Subject',
            entityId: id,
            before: { name: before.name },
            after: { name: after.name },
            context: ctx,
          },
          tx,
        );
        return after;
      });
    } catch (e) {
      if (isUnique(e)) throw conflict(ErrorCode.SUBJECT_NAME_TAKEN, 'A subject with this name already exists.');
      throw e;
    }
  }

  async changeStatus(
    actor: AuditActor,
    id: string,
    status: SubjectStatus,
    reason: string | undefined,
    ctx: AuditContext,
  ): Promise<Subject> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.subject.findUnique({ where: { id } });
      if (!before) throw notFound('Subject not found.');
      const after = await tx.subject.update({ where: { id }, data: { status } });
      await writeAudit(
        {
          actor,
          action: AuditAction.SUBJECT_STATUS_CHANGED,
          entityType: 'Subject',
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
  if (!parsed.success) throw notFound('Subject not found.');
  return parsed.data;
}

export function subjectRoutes(deps: AppDeps): RouteDef[] {
  const svc = new SubjectsService(deps.prisma);

  return [
    {
      method: 'post',
      path: '/admin/subjects',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createSubjectSchema.parse(req.body);
        const subject = await svc.create(actorOf(req), body.name, auditContext(req));
        sendOk(res, toSubjectDto(subject), { status: 201, message: 'Subject created.' });
      },
    },
    {
      method: 'get',
      path: '/admin/subjects',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listSubjectsQuery.parse(req.query);
        const items = await svc.list(q);
        sendOk(res, items.map(toSubjectDto));
      },
    },
    {
      method: 'patch',
      path: '/admin/subjects/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateSubjectSchema.parse(req.body);
        const subject = await svc.update(actorOf(req), idParam(req.params.id), body.name, auditContext(req));
        sendOk(res, toSubjectDto(subject), { message: 'Subject updated.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/subjects/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = changeSubjectStatusSchema.parse(req.body);
        const subject = await svc.changeStatus(
          actorOf(req),
          idParam(req.params.id),
          body.status,
          body.reason,
          auditContext(req),
        );
        sendOk(res, toSubjectDto(subject), { message: 'Subject status updated.' });
      },
    },
  ];
}
