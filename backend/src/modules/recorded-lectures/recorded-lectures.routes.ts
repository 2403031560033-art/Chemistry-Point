import { Prisma, type PrismaClient, type Role } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { extractYouTubeVideoId, toYouTubeNoCookieEmbedUrl, toYouTubeWatchUrl } from '../../lib/youtube.js';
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

const createLectureSchema = z
  .object({
    title: z.string().trim().min(1, 'Lecture title is required.').max(160),
    description: optionalText(1000),
    batchId: z.string().uuid('Select a valid batch.'),
    courseId: z.string().uuid('Select a valid course.'),
    classId: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
        z.string().uuid('Select a valid class.').nullable().optional(),
      ),
    youtubeUrl: z.string().trim().min(1, 'Enter a YouTube link.').max(500),
    durationMinutes: z.coerce.number().int().min(1).max(720).nullable().optional(),
    isPublished: z.boolean().default(true),
  })
  .strict();

const updateLectureSchema = z
  .object({
    title: z.string().trim().min(1, 'Lecture title is required.').max(160).optional(),
    description: optionalText(1000),
    classId: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
        z.string().uuid('Select a valid class.').nullable().optional(),
      ),
    youtubeUrl: z.string().trim().min(1).max(500).optional(),
    durationMinutes: z.coerce.number().int().min(1).max(720).nullable().optional(),
    isPublished: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const listLecturesQuery = z.object({
  batchId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  isPublished: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

const lectureInclude = {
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
} satisfies Prisma.RecordedLectureInclude;

type LectureWithDetails = Prisma.RecordedLectureGetPayload<{ include: typeof lectureInclude }>;

export function toRecordedLectureDto(l: LectureWithDetails) {
  return {
    id: l.id,
    title: l.title,
    description: l.description,
    batchId: l.batchId,
    courseId: l.courseId,
    classId: l.classId,
    youtubeVideoId: l.youtubeVideoId,
    youtubeUrl: toYouTubeWatchUrl(l.youtubeVideoId),
    embedUrl: toYouTubeNoCookieEmbedUrl(l.youtubeVideoId),
    durationMinutes: l.durationMinutes,
    isPublished: l.isPublished,
    publishedAt: l.publishedAt?.toISOString() ?? null,
    batch: l.batch,
    course: l.course,
    class: l.class
      ? {
          id: l.class.id,
          title: l.class.title,
          scheduledStart: l.class.scheduledStart.toISOString(),
          classType: l.class.classType,
        }
      : null,
    uploadedBy: l.uploadedBy,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

export class RecordedLecturesService {
  constructor(private readonly prisma: PrismaClient) {}

  private async assertValidRefs(opts: {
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
   * D-12: Validate YouTube URL (`youtube.com` or `youtu.be`), extract and store ONLY the 11-char video ID.
   */
  async create(
    actor: AuditActor & { id: string; role: Role },
    input: z.infer<typeof createLectureSchema>,
    ctx: AuditContext,
  ): Promise<LectureWithDetails> {
    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, input.batchId);
    }
    const youtubeVideoId = extractYouTubeVideoId(input.youtubeUrl);
    await this.assertValidRefs(input);

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.recordedLecture.create({
        data: {
          title: input.title,
          description: input.description ?? null,
          batchId: input.batchId,
          courseId: input.courseId,
          classId: input.classId ?? null,
          uploadedById: actor.id,
          youtubeVideoId,
          durationMinutes: input.durationMinutes ?? null,
          isPublished: input.isPublished,
          publishedAt: input.isPublished ? new Date() : null,
        },
        include: lectureInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.RECORDED_LECTURE_CREATED,
          entityType: 'RecordedLecture',
          entityId: created.id,
          after: {
            title: created.title,
            batchId: created.batchId,
            courseId: created.courseId,
            classId: created.classId,
            youtubeVideoId: created.youtubeVideoId,
            isPublished: created.isPublished,
          },
          context: ctx,
        },
        tx,
      );

      return created;
    });
  }

  async update(
    actor: AuditActor & { id: string; role: Role },
    lectureId: string,
    input: z.infer<typeof updateLectureSchema>,
    ctx: AuditContext,
  ): Promise<LectureWithDetails> {
    const existing = await this.prisma.recordedLecture.findUnique({ where: { id: lectureId } });
    if (!existing) throw notFound('Recorded lecture not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.batchId);
    }

    const nextVideoId =
      input.youtubeUrl !== undefined
        ? extractYouTubeVideoId(input.youtubeUrl)
        : existing.youtubeVideoId;

    if (input.classId) {
      await this.assertValidRefs({
        batchId: existing.batchId,
        courseId: existing.courseId,
        classId: input.classId,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.recordedLecture.update({
        where: { id: lectureId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.classId !== undefined ? { classId: input.classId } : {}),
          ...(input.durationMinutes !== undefined
            ? { durationMinutes: input.durationMinutes }
            : {}),
          youtubeVideoId: nextVideoId,
          ...(input.isPublished !== undefined
            ? {
                isPublished: input.isPublished,
                publishedAt: input.isPublished
                  ? (existing.publishedAt ?? new Date())
                  : null,
              }
            : {}),
        },
        include: lectureInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.RECORDED_LECTURE_UPDATED,
          entityType: 'RecordedLecture',
          entityId: lectureId,
          before: {
            title: existing.title,
            youtubeVideoId: existing.youtubeVideoId,
            isPublished: existing.isPublished,
          },
          after: {
            title: updated.title,
            youtubeVideoId: updated.youtubeVideoId,
            isPublished: updated.isPublished,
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
    lectureId: string,
    ctx: AuditContext,
  ): Promise<void> {
    const existing = await this.prisma.recordedLecture.findUnique({ where: { id: lectureId } });
    if (!existing) throw notFound('Recorded lecture not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.batchId);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.recordedLecture.delete({ where: { id: lectureId } });
      await writeAudit(
        {
          actor,
          action: AuditAction.RECORDED_LECTURE_DELETED,
          entityType: 'RecordedLecture',
          entityId: lectureId,
          before: {
            title: existing.title,
            batchId: existing.batchId,
            courseId: existing.courseId,
            youtubeVideoId: existing.youtubeVideoId,
          },
          context: ctx,
        },
        tx,
      );
    });
  }

  async listForAdmin(q: z.infer<typeof listLecturesQuery>): Promise<LectureWithDetails[]> {
    return this.prisma.recordedLecture.findMany({
      where: {
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.courseId ? { courseId: q.courseId } : {}),
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.isPublished !== undefined ? { isPublished: q.isPublished } : {}),
      },
      include: lectureInclude,
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async listForTeacher(
    teacher: { id: string; role: Role },
    q: z.infer<typeof listLecturesQuery>,
  ): Promise<LectureWithDetails[]> {
    if (q.batchId) {
      await Policy.assertTeacherAssignedToBatch(this.prisma, teacher, q.batchId);
    }
    return this.prisma.recordedLecture.findMany({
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
      include: lectureInclude,
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async listForStudent(
    student: { id: string; role: Role },
    q: z.infer<typeof listLecturesQuery>,
  ): Promise<LectureWithDetails[]> {
    if (q.batchId) {
      await Policy.assertStudentEnrolledInBatch(this.prisma, student, q.batchId);
    }
    return this.prisma.recordedLecture.findMany({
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
      include: lectureInclude,
      orderBy: [{ createdAt: 'desc' }],
    });
  }
}

function idParam(raw: unknown): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound('Recorded lecture not found.');
  return parsed.data;
}

export function recordedLectureRoutes(deps: AppDeps): RouteDef[] {
  const svc = new RecordedLecturesService(deps.prisma);

  return [
    // Admin recorded lecture endpoints
    {
      method: 'post',
      path: '/admin/lectures',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createLectureSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.create(actor, body, auditContext(req));
        sendOk(res, toRecordedLectureDto(created), { status: 201, message: 'Recorded lecture saved.' });
      },
    },
    {
      method: 'get',
      path: '/admin/lectures',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listLecturesQuery.parse(req.query);
        const items = await svc.listForAdmin(q);
        sendOk(res, items.map(toRecordedLectureDto));
      },
    },
    {
      method: 'patch',
      path: '/admin/lectures/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateLectureSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.update(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toRecordedLectureDto(updated), { message: 'Recorded lecture updated.' });
      },
    },
    {
      method: 'delete',
      path: '/admin/lectures/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        await svc.remove(actor, idParam(req.params.id), auditContext(req));
        sendOk(res, null, { message: 'Recorded lecture deleted.' });
      },
    },

    // Teacher recorded lecture endpoints (assigned batches only)
    {
      method: 'post',
      path: '/teacher/lectures',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = createLectureSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.create(actor, body, auditContext(req));
        sendOk(res, toRecordedLectureDto(created), { status: 201, message: 'Recorded lecture saved.' });
      },
    },
    {
      method: 'get',
      path: '/teacher/lectures',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const q = listLecturesQuery.parse(req.query);
        const { user } = authOf(req);
        const items = await svc.listForTeacher(user, q);
        sendOk(res, items.map(toRecordedLectureDto));
      },
    },
    {
      method: 'patch',
      path: '/teacher/lectures/:id',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = updateLectureSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.update(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toRecordedLectureDto(updated), { message: 'Recorded lecture updated.' });
      },
    },
    {
      method: 'delete',
      path: '/teacher/lectures/:id',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        await svc.remove(actor, idParam(req.params.id), auditContext(req));
        sendOk(res, null, { message: 'Recorded lecture deleted.' });
      },
    },

    // Student recorded lectures listing (published records of active enrolments only; never exposes raw youtubeUrl per D-14)
    {
      method: 'get',
      path: '/student/lectures',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const q = listLecturesQuery.parse(req.query);
        const { user } = authOf(req);
        const items = await svc.listForStudent(user, q);
        sendOk(
          res,
          items.map((l) => ({
            ...toRecordedLectureDto(l),
            youtubeUrl: null,
          })),
        );
      },
    },
  ];
}
