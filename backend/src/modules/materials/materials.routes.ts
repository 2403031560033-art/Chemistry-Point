import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient, type Role } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, forbidden, notFound } from '../../lib/errors.js';
import { SIGNED_URL_EXPIRES_IN_SECONDS, validateMaterialBuffer } from '../../lib/file-validation.js';
import { sendOk } from '../../lib/http.js';
import { parseMultipartRequest } from '../../lib/multipart.js';
import { createStorageFromEnv, type StorageProvider } from '../../lib/supabase-storage.js';
import { Policy } from '../../policy/index.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { uuidParam } from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);
const TEACHER_ONLY = access(['TEACHER']);
const STUDENT_ONLY = access(['STUDENT']);

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const boolString = z
  .preprocess(
    (v) => (typeof v === 'boolean' ? String(v) : v),
    z.enum(['true', 'false']).optional(),
  )
  .transform((v) => (v === undefined ? true : v === 'true'));

const uploadFieldsSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required.').max(160),
    description: optionalText(1000),
    batchId: z.string().uuid('Select a valid batch.'),
    courseId: z.string().uuid('Select a valid course.'),
    classId: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.string().uuid('Select a valid class.').optional(),
      ),
    isPublished: boolString,
  })
  .strict();

const updateMaterialMetadataSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required.').max(160).optional(),
    description: optionalText(1000),
    classId: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
        z.string().uuid('Select a valid class.').nullable().optional(),
      ),
    isPublished: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const listMaterialsQuery = z.object({
  batchId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  isPublished: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

const materialInclude = {
  batch: { select: { id: true, name: true, code: true, type: true, status: true } },
  course: {
    select: {
      id: true,
      title: true,
      status: true,
      subject: { select: { id: true, name: true } },
    },
  },
  class: { select: { id: true, title: true, scheduledStart: true, classType: true } },
  uploadedBy: { select: { id: true, loginId: true, name: true, role: true } },
} satisfies Prisma.StudyMaterialInclude;

type MaterialWithDetails = Prisma.StudyMaterialGetPayload<{ include: typeof materialInclude }>;

export function toMaterialDto(m: MaterialWithDetails) {
  return {
    id: m.id,
    title: m.title,
    description: m.description,
    batchId: m.batchId,
    courseId: m.courseId,
    classId: m.classId,
    isPublished: m.isPublished,
    originalName: m.originalName,
    mimeType: m.mimeType,
    sizeBytes: m.sizeBytes,
    batch: m.batch,
    course: m.course,
    class: m.class
      ? {
          id: m.class.id,
          title: m.class.title,
          scheduledStart: m.class.scheduledStart.toISOString(),
          classType: m.class.classType,
        }
      : null,
    uploadedBy: m.uploadedBy,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

export class MaterialsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageProvider,
  ) {}

  private async assertValidBatchCourseClass(opts: {
    batchId: string;
    courseId: string;
    classId?: string | null;
  }) {
    const batch = await this.prisma.batch.findUnique({ where: { id: opts.batchId } });
    if (!batch || batch.status === 'ARCHIVED') {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected batch does not exist or is archived.');
    }

    const batchCourse = await this.prisma.batchCourse.findUnique({
      where: { batchId_courseId: { batchId: opts.batchId, courseId: opts.courseId } },
      include: { course: true },
    });
    if (!batchCourse || batchCourse.course.status === 'ARCHIVED') {
      throw badRequest(
        ErrorCode.INVALID_REFERENCE,
        'Selected course is not linked to this batch or is archived.',
      );
    }

    if (opts.classId) {
      const cls = await this.prisma.classSession.findUnique({ where: { id: opts.classId } });
      if (!cls || cls.batchId !== opts.batchId || cls.courseId !== opts.courseId) {
        throw badRequest(
          ErrorCode.INVALID_REFERENCE,
          'Selected class does not belong to the chosen batch and course.',
        );
      }
    }
  }

  /**
   * D-21 to D-24:
   * - Validates real binary content (magic bytes, container structure, 25 MB limit).
   * - Checks teacher batch assignment (D-08).
   * - Uploads to private Supabase bucket; only saves metadata row in Postgres after storage confirms.
   */
  async create(
    actor: AuditActor & { id: string; role: Role },
    fields: z.infer<typeof uploadFieldsSchema>,
    file: { filename: string; buffer: Buffer },
    ctx: AuditContext,
  ): Promise<MaterialWithDetails> {
    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, fields.batchId);
    }
    await this.assertValidBatchCourseClass(fields);

    const validated = validateMaterialBuffer(file.buffer, file.filename);
    const objectPath = `materials/${fields.batchId}/${fields.courseId}/${randomUUID()}.${validated.ext}`;

    await this.storage.uploadObject(objectPath, file.buffer, validated.mimeType);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.studyMaterial.create({
          data: {
            title: fields.title,
            description: fields.description ?? null,
            batchId: fields.batchId,
            courseId: fields.courseId,
            classId: fields.classId ?? null,
            uploadedById: actor.id,
            isPublished: fields.isPublished,
            bucket: this.storage.bucket,
            storagePath: objectPath,
            originalName: validated.safeOriginalName,
            mimeType: validated.mimeType,
            sizeBytes: validated.sizeBytes,
          },
          include: materialInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.MATERIAL_UPLOADED,
            entityType: 'StudyMaterial',
            entityId: created.id,
            after: {
              title: created.title,
              batchId: created.batchId,
              courseId: created.courseId,
              classId: created.classId,
              isPublished: created.isPublished,
              originalName: created.originalName,
              mimeType: created.mimeType,
              sizeBytes: created.sizeBytes,
              storagePath: created.storagePath,
            },
            context: ctx,
          },
          tx,
        );

        return created;
      });
    } catch (err) {
      // Compensating delete so orphan objects do not remain in Supabase Storage
      await this.storage.deleteObject(objectPath);
      throw err;
    }
  }

  /**
   * D-41: No version history in Version 1.
   * Uploading a new file replaces the old one in Supabase + Postgres and is audit-logged.
   */
  async replaceFile(
    actor: AuditActor & { id: string; role: Role },
    materialId: string,
    file: { filename: string; buffer: Buffer },
    optionalFields: { title?: string; description?: string | null; isPublished?: boolean },
    ctx: AuditContext,
  ): Promise<MaterialWithDetails> {
    const existing = await this.prisma.studyMaterial.findUnique({ where: { id: materialId } });
    if (!existing) throw notFound('Study material not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.batchId);
    }

    const validated = validateMaterialBuffer(file.buffer, file.filename);
    const newPath = `materials/${existing.batchId}/${existing.courseId}/${randomUUID()}.${validated.ext}`;

    await this.storage.uploadObject(newPath, file.buffer, validated.mimeType);

    let updated: MaterialWithDetails;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const row = await tx.studyMaterial.update({
          where: { id: materialId },
          data: {
            ...(optionalFields.title !== undefined ? { title: optionalFields.title } : {}),
            ...(optionalFields.description !== undefined
              ? { description: optionalFields.description }
              : {}),
            ...(optionalFields.isPublished !== undefined
              ? { isPublished: optionalFields.isPublished }
              : {}),
            bucket: this.storage.bucket,
            storagePath: newPath,
            originalName: validated.safeOriginalName,
            mimeType: validated.mimeType,
            sizeBytes: validated.sizeBytes,
          },
          include: materialInclude,
        });

        await writeAudit(
          {
            actor,
            action: AuditAction.MATERIAL_REPLACED,
            entityType: 'StudyMaterial',
            entityId: materialId,
            before: {
              originalName: existing.originalName,
              mimeType: existing.mimeType,
              sizeBytes: existing.sizeBytes,
              storagePath: existing.storagePath,
            },
            after: {
              originalName: row.originalName,
              mimeType: row.mimeType,
              sizeBytes: row.sizeBytes,
              storagePath: row.storagePath,
            },
            context: ctx,
          },
          tx,
        );
        return row;
      });
    } catch (err) {
      await this.storage.deleteObject(newPath).catch(() => undefined);
      throw err;
    }

    // Delete old object only after DB update has committed; do not delete newPath if cleanup fails.
    await this.storage.deleteObject(existing.storagePath).catch(() => undefined);
    return updated;
  }

  async updateMetadata(
    actor: AuditActor & { id: string; role: Role },
    materialId: string,
    input: z.infer<typeof updateMaterialMetadataSchema>,
    ctx: AuditContext,
  ): Promise<MaterialWithDetails> {
    const existing = await this.prisma.studyMaterial.findUnique({ where: { id: materialId } });
    if (!existing) throw notFound('Study material not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.batchId);
    }

    if (input.classId) {
      await this.assertValidBatchCourseClass({
        batchId: existing.batchId,
        courseId: existing.courseId,
        classId: input.classId,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.studyMaterial.update({
        where: { id: materialId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.classId !== undefined ? { classId: input.classId } : {}),
          ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
        },
        include: materialInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.MATERIAL_UPDATED,
          entityType: 'StudyMaterial',
          entityId: materialId,
          before: {
            title: existing.title,
            isPublished: existing.isPublished,
            classId: existing.classId,
          },
          after: {
            title: updated.title,
            isPublished: updated.isPublished,
            classId: updated.classId,
          },
          context: ctx,
        },
        tx,
      );
      return updated;
    });
  }

  async remove(
    actor: AuditActor & { id: string; role: Role },
    materialId: string,
    ctx: AuditContext,
  ): Promise<void> {
    const existing = await this.prisma.studyMaterial.findUnique({ where: { id: materialId } });
    if (!existing) throw notFound('Study material not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.batchId);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.studyMaterial.delete({ where: { id: materialId } });
      await writeAudit(
        {
          actor,
          action: AuditAction.MATERIAL_DELETED,
          entityType: 'StudyMaterial',
          entityId: materialId,
          before: {
            title: existing.title,
            batchId: existing.batchId,
            courseId: existing.courseId,
            originalName: existing.originalName,
            storagePath: existing.storagePath,
          },
          context: ctx,
        },
        tx,
      );
    });

    await this.storage.deleteObject(existing.storagePath);
  }

  /**
   * D-23: Generate a 5-minute (300 s) signed download link after verifying role & record permission:
   * - ADMIN: any material
   * - TEACHER: material belongs to a batch assigned to the teacher
   * - STUDENT: material is published (`isPublished = true`) AND student holds an ACTIVE enrolment in `material.batchId`
   */
  async getSignedDownloadUrl(
    actor: { id: string; role: Role },
    materialId: string,
  ): Promise<{
    signedUrl: string;
    expiresInSeconds: number;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
  }> {
    const material = await this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
    });
    if (!material) throw notFound('Study material not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, material.batchId);
    } else if (actor.role === 'STUDENT') {
      if (!material.isPublished) {
        throw forbidden('This study material is not published.');
      }
      await Policy.assertStudentEnrolledInBatch(this.prisma, actor, material.batchId);
    }

    const { signedUrl, expiresInSeconds } = await this.storage.createSignedDownloadUrl(
      material.storagePath,
      SIGNED_URL_EXPIRES_IN_SECONDS,
      material.originalName,
    );

    return {
      signedUrl,
      expiresInSeconds,
      originalName: material.originalName,
      mimeType: material.mimeType,
      sizeBytes: material.sizeBytes,
    };
  }

  async listForAdmin(q: z.infer<typeof listMaterialsQuery>): Promise<MaterialWithDetails[]> {
    return this.prisma.studyMaterial.findMany({
      where: {
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.courseId ? { courseId: q.courseId } : {}),
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.isPublished !== undefined ? { isPublished: q.isPublished } : {}),
      },
      include: materialInclude,
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async listForTeacher(
    teacher: { id: string; role: Role },
    q: z.infer<typeof listMaterialsQuery>,
  ): Promise<MaterialWithDetails[]> {
    if (q.batchId) {
      await Policy.assertTeacherAssignedToBatch(this.prisma, teacher, q.batchId);
    }
    return this.prisma.studyMaterial.findMany({
      where: {
        batch: {
          status: { not: 'ARCHIVED' },
          batchTeachers: { some: { teacherUserId: teacher.id } },
        },
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.courseId ? { courseId: q.courseId } : {}),
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.isPublished !== undefined ? { isPublished: q.isPublished } : {}),
      },
      include: materialInclude,
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async listForStudent(
    student: { id: string; role: Role },
    q: z.infer<typeof listMaterialsQuery>,
  ): Promise<MaterialWithDetails[]> {
    if (q.batchId) {
      await Policy.assertStudentEnrolledInBatch(this.prisma, student, q.batchId);
    }
    return this.prisma.studyMaterial.findMany({
      where: {
        isPublished: true,
        batch: {
          status: { not: 'ARCHIVED' },
          enrolments: {
            some: {
              studentUserId: student.id,
              status: 'ACTIVE',
            },
          },
        },
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.courseId ? { courseId: q.courseId } : {}),
        ...(q.classId ? { classId: q.classId } : {}),
      },
      include: materialInclude,
      orderBy: [{ createdAt: 'desc' }],
    });
  }
}

function idParam(raw: unknown): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound('Study material not found.');
  return parsed.data;
}

export function materialRoutes(deps: AppDeps): RouteDef[] {
  const storage = deps.storage ?? createStorageFromEnv(deps.env);
  const svc = new MaterialsService(deps.prisma, storage);

  const handleUpload = async (req: Parameters<RouteDef['handler']>[0], res: Parameters<RouteDef['handler']>[1]) => {
    const parsed = await parseMultipartRequest(req);
    if (!parsed.file) {
      throw badRequest(ErrorCode.VALIDATION_ERROR, 'Please attach a file to upload.');
    }
    const fields = uploadFieldsSchema.parse(parsed.fields);
    const { user } = authOf(req);
    const actor = { ...actorOf(req), id: user.id, role: user.role };
    const created = await svc.create(actor, fields, parsed.file, auditContext(req));
    sendOk(res, toMaterialDto(created), { status: 201, message: 'Study material uploaded.' });
  };

  const handleReplaceFile = async (
    req: Parameters<RouteDef['handler']>[0],
    res: Parameters<RouteDef['handler']>[1],
  ) => {
    const parsed = await parseMultipartRequest(req);
    if (!parsed.file) {
      throw badRequest(ErrorCode.VALIDATION_ERROR, 'Please attach a replacement file.');
    }
    const optionalSchema = z
      .object({
        title: z.string().trim().min(1).max(160).optional(),
        description: optionalText(1000),
        isPublished: z
          .enum(['true', 'false'])
          .optional()
          .transform((v) => (v === undefined ? undefined : v === 'true')),
      })
      .strict();
    const optionalFields = optionalSchema.parse(parsed.fields);
    const { user } = authOf(req);
    const actor = { ...actorOf(req), id: user.id, role: user.role };
    const updated = await svc.replaceFile(
      actor,
      idParam(req.params.id),
      parsed.file,
      optionalFields,
      auditContext(req),
    );
    sendOk(res, toMaterialDto(updated), { message: 'File replaced.' });
  };

  return [
    // Admin materials endpoints
    {
      method: 'post',
      path: '/admin/materials',
      access: ADMIN_ONLY,
      handler: handleUpload,
    },
    {
      method: 'get',
      path: '/admin/materials',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listMaterialsQuery.parse(req.query);
        const items = await svc.listForAdmin(q);
        sendOk(res, items.map(toMaterialDto));
      },
    },
    {
      method: 'patch',
      path: '/admin/materials/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateMaterialMetadataSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.updateMetadata(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toMaterialDto(updated), { message: 'Study material updated.' });
      },
    },
    {
      method: 'post',
      path: '/admin/materials/:id/replace-file',
      access: ADMIN_ONLY,
      handler: handleReplaceFile,
    },
    {
      method: 'delete',
      path: '/admin/materials/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        await svc.remove(actor, idParam(req.params.id), auditContext(req));
        sendOk(res, null, { message: 'Study material deleted.' });
      },
    },

    // Teacher materials endpoints (assigned batches only)
    {
      method: 'post',
      path: '/teacher/materials',
      access: TEACHER_ONLY,
      handler: handleUpload,
    },
    {
      method: 'get',
      path: '/teacher/materials',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const q = listMaterialsQuery.parse(req.query);
        const { user } = authOf(req);
        const items = await svc.listForTeacher(user, q);
        sendOk(res, items.map(toMaterialDto));
      },
    },
    {
      method: 'patch',
      path: '/teacher/materials/:id',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = updateMaterialMetadataSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.updateMetadata(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toMaterialDto(updated), { message: 'Study material updated.' });
      },
    },
    {
      method: 'post',
      path: '/teacher/materials/:id/replace-file',
      access: TEACHER_ONLY,
      handler: handleReplaceFile,
    },
    {
      method: 'delete',
      path: '/teacher/materials/:id',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        await svc.remove(actor, idParam(req.params.id), auditContext(req));
        sendOk(res, null, { message: 'Study material deleted.' });
      },
    },

    // Student materials listing (published materials of active enrolments only)
    {
      method: 'get',
      path: '/student/materials',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const q = listMaterialsQuery.parse(req.query);
        const { user } = authOf(req);
        const items = await svc.listForStudent(user, q);
        sendOk(res, items.map(toMaterialDto));
      },
    },

    // Authorized 5-minute signed download link endpoint (PRD §8.5 /files/:id/access)
    {
      method: 'get',
      path: '/files/:id/access',
      access: access(['ADMIN', 'TEACHER', 'STUDENT']),
      handler: async (req, res) => {
        const { user } = authOf(req);
        const signed = await svc.getSignedDownloadUrl(user, idParam(req.params.id));
        res.setHeader('Cache-Control', 'no-store');
        sendOk(res, signed);
      },
    },
  ];
}
