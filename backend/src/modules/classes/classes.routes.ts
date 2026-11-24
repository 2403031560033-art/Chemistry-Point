import {
  Prisma,
  type ClassStatus,
  type ClassType,
  type PrismaClient,
  type Role,
} from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { getIstDayBoundsUtc, parseClassInstantUtc } from '../../lib/time.js';
import { extractYouTubeVideoId, toYouTubeNoCookieEmbedUrl, toYouTubeWatchUrl } from '../../lib/youtube.js';
import { Policy } from '../../policy/index.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import {
  notifyActiveBatchStudents,
  notifyClassLiveNow,
} from '../notifications/notifications.service.js';
import { uuidParam } from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);
const TEACHER_ONLY = access(['TEACHER']);
const STUDENT_ONLY = access(['STUDENT']);

const classTypeEnum = z.enum(['LIVE', 'OFFLINE']);
const classStatusEnum = z.enum(['SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED']);

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const dateTimeField = z
  .string()
  .trim()
  .min(10, 'Enter a valid date and time.')
  .transform((v, ctx) => {
    const d = parseClassInstantUtc(v);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid date/time format.' });
      return z.NEVER;
    }
    return d;
  });

const adminCreateClassSchema = z
  .object({
    title: z.string().trim().min(1, 'Class title is required.').max(160),
    description: optionalText(1000),
    batchId: z.string().uuid('Select a valid batch.'),
    courseId: z.string().uuid('Select a valid course.'),
    teacherUserId: z.string().uuid('Select a valid teacher.'),
    classType: classTypeEnum,
    scheduledStart: dateTimeField,
    scheduledEnd: dateTimeField,
    youtubeUrl: optionalText(500),
    isPublished: z.boolean().default(false),
    overrideConflicts: z.boolean().default(false),
    overrideReason: optionalText(500),
  })
  .strict();

const teacherCreateClassSchema = z
  .object({
    title: z.string().trim().min(1, 'Class title is required.').max(160),
    description: optionalText(1000),
    batchId: z.string().uuid('Select a valid batch.'),
    courseId: z.string().uuid('Select a valid course.'),
    classType: classTypeEnum,
    scheduledStart: dateTimeField,
    scheduledEnd: dateTimeField,
    youtubeUrl: optionalText(500),
    isPublished: z.boolean().default(false),
  })
  .strict();

const adminUpdateClassSchema = z
  .object({
    title: z.string().trim().min(1, 'Class title is required.').max(160).optional(),
    description: optionalText(1000),
    batchId: z.string().uuid('Select a valid batch.').optional(),
    courseId: z.string().uuid('Select a valid course.').optional(),
    teacherUserId: z.string().uuid('Select a valid teacher.').optional(),
    classType: classTypeEnum.optional(),
    status: classStatusEnum.optional(),
    scheduledStart: dateTimeField.optional(),
    scheduledEnd: dateTimeField.optional(),
    youtubeUrl: optionalText(500),
    isPublished: z.boolean().optional(),
    overrideConflicts: z.boolean().default(false),
    overrideReason: optionalText(500),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const teacherUpdateClassSchema = z
  .object({
    title: z.string().trim().min(1, 'Class title is required.').max(160).optional(),
    description: optionalText(1000),
    courseId: z.string().uuid('Select a valid course.').optional(),
    classType: classTypeEnum.optional(),
    status: classStatusEnum.optional(),
    scheduledStart: dateTimeField.optional(),
    scheduledEnd: dateTimeField.optional(),
    youtubeUrl: optionalText(500),
    isPublished: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const listClassesQuery = z.object({
  batchId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  teacherUserId: z.string().uuid().optional(),
  classType: classTypeEnum.optional(),
  status: classStatusEnum.optional(),
  isPublished: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  from: z.string().optional(),
  to: z.string().optional(),
  day: z.enum(['today', 'tomorrow', 'upcoming']).optional(),
});

const changeStatusSchema = z
  .object({
    status: classStatusEnum,
    reason: optionalText(500),
  })
  .strict();

const publishRecordingSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: optionalText(1000),
    durationMinutes: z.coerce.number().int().min(1).max(720).nullable().optional(),
  })
  .strict();

/**
 * D-16 Class status state machine:
 * - LIVE classes: SCHEDULED -> LIVE -> COMPLETED, or SCHEDULED/LIVE -> CANCELLED.
 * - OFFLINE classes: SCHEDULED -> COMPLETED or SCHEDULED -> CANCELLED (cannot be LIVE).
 * - No going backwards; COMPLETED and CANCELLED are terminal.
 */
export function assertValidStatusTransition(
  current: ClassStatus,
  next: ClassStatus,
  classType: ClassType,
): void {
  if (current === next) return;

  if (next === 'LIVE' && classType !== 'LIVE') {
    throw badRequest(
      ErrorCode.INVALID_STATUS_TRANSITION,
      'Offline classes cannot be marked as LIVE.',
    );
  }

  const allowed: Record<ClassStatus, ClassStatus[]> =
    classType === 'LIVE'
      ? {
          SCHEDULED: ['LIVE', 'CANCELLED'],
          LIVE: ['COMPLETED', 'CANCELLED'],
          COMPLETED: [],
          CANCELLED: [],
        }
      : {
          SCHEDULED: ['COMPLETED', 'CANCELLED'],
          LIVE: ['COMPLETED', 'CANCELLED'],
          COMPLETED: [],
          CANCELLED: [],
        };

  if (!allowed[current].includes(next)) {
    throw badRequest(
      ErrorCode.INVALID_STATUS_TRANSITION,
      `Cannot transition class status from ${current} to ${next} (D-16).`,
    );
  }
}

export const classInclude = {
  batch: { select: { id: true, name: true, code: true, type: true, status: true } },
  course: {
    select: {
      id: true,
      title: true,
      status: true,
      subject: { select: { id: true, name: true } },
    },
  },
  teacher: {
    select: {
      id: true,
      loginId: true,
      name: true,
      status: true,
      teacherProfile: { include: { subject: { select: { id: true, name: true } } } },
    },
  },
} satisfies Prisma.ClassSessionInclude;

export type ClassWithDetails = Prisma.ClassSessionGetPayload<{ include: typeof classInclude }>;

export function toClassDto(c: ClassWithDetails) {
  const durationMinutes = Math.round(
    (c.scheduledEnd.getTime() - c.scheduledStart.getTime()) / 60_000,
  );
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    batchId: c.batchId,
    courseId: c.courseId,
    teacherUserId: c.teacherUserId,
    classType: c.classType,
    status: c.status,
    isPublished: c.isPublished,
    scheduledStart: c.scheduledStart.toISOString(),
    scheduledEnd: c.scheduledEnd.toISOString(),
    durationMinutes,
    youtubeVideoId: c.youtubeVideoId,
    youtubeUrl: c.youtubeVideoId ? toYouTubeWatchUrl(c.youtubeVideoId) : null,
    embedUrl:
      c.classType === 'LIVE' && c.youtubeVideoId
        ? toYouTubeNoCookieEmbedUrl(c.youtubeVideoId)
        : null,
    conflictOverrideReason: c.conflictOverrideReason,
    liveStartedAt: c.liveStartedAt?.toISOString() ?? null,
    liveEndedAt: c.liveEndedAt?.toISOString() ?? null,
    statusChangeReason: c.statusChangeReason,
    batch: c.batch,
    course: c.course,
    teacher: {
      id: c.teacher.id,
      loginId: c.teacher.loginId,
      name: c.teacher.name,
      subject: c.teacher.teacherProfile?.subject ?? null,
    },
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

/**
 * D-14 Student-safe class DTO:
 * - Never exposes raw youtubeUrl.
 * - Exposes youtube-nocookie.com embedUrl (autoplay=0) and canJoin=true ONLY when
 *   classType === LIVE, isPublished === true, and status === LIVE.
 */
export function toStudentClassDto(c: ClassWithDetails) {
  const durationMinutes = Math.round(
    (c.scheduledEnd.getTime() - c.scheduledStart.getTime()) / 60_000,
  );
  const canJoin = c.classType === 'LIVE' && c.isPublished && c.status === 'LIVE';
  return {
    id: c.id,
    title: c.title,
    description: c.description,
    batchId: c.batchId,
    courseId: c.courseId,
    teacherUserId: c.teacherUserId,
    classType: c.classType,
    status: c.status,
    isPublished: c.isPublished,
    scheduledStart: c.scheduledStart.toISOString(),
    scheduledEnd: c.scheduledEnd.toISOString(),
    durationMinutes,
    canJoin,
    embedUrl:
      canJoin && c.youtubeVideoId ? toYouTubeNoCookieEmbedUrl(c.youtubeVideoId) : null,
    youtubeVideoId: null,
    youtubeUrl: null,
    conflictOverrideReason: null,
    liveStartedAt: c.liveStartedAt?.toISOString() ?? null,
    liveEndedAt: c.liveEndedAt?.toISOString() ?? null,
    batch: c.batch,
    course: c.course,
    teacher: {
      id: c.teacher.id,
      loginId: c.teacher.loginId,
      name: c.teacher.name,
      subject: c.teacher.teacherProfile?.subject ?? null,
    },
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export class ClassesService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Validate batch, course, teacher and their links:
   * - Batch must exist and not be ARCHIVED.
   * - Course must exist, not be ARCHIVED, and be linked to the batch (`BatchCourse`).
   * - Teacher must exist, have role TEACHER, not be ARCHIVED, and be assigned to the batch (`BatchTeacher`).
   */
  private async assertValidRefs(
    opts: { batchId: string; courseId: string; teacherUserId: string },
    tx: Prisma.TransactionClient | PrismaClient,
  ) {
    const batch = await tx.batch.findUnique({ where: { id: opts.batchId } });
    if (!batch || batch.status === 'ARCHIVED') {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected batch does not exist or is archived.');
    }

    const batchCourse = await tx.batchCourse.findUnique({
      where: { batchId_courseId: { batchId: opts.batchId, courseId: opts.courseId } },
      include: { course: true },
    });
    if (!batchCourse || batchCourse.course.status === 'ARCHIVED') {
      throw badRequest(
        ErrorCode.INVALID_REFERENCE,
        'Selected course is not linked to this batch or is archived.',
      );
    }

    const batchTeacher = await tx.batchTeacher.findUnique({
      where: { batchId_teacherUserId: { batchId: opts.batchId, teacherUserId: opts.teacherUserId } },
      include: { teacher: true },
    });
    if (
      !batchTeacher ||
      batchTeacher.teacher.role !== 'TEACHER' ||
      batchTeacher.teacher.status === 'ARCHIVED'
    ) {
      throw badRequest(
        ErrorCode.INVALID_REFERENCE,
        'Selected teacher is not assigned to this batch or is archived.',
      );
    }
  }

  /**
   * D-12 & D-17:
   * - LIVE class: requires a valid YouTube link (youtube.com or youtu.be), extracts and stores the 11-char video ID only.
   * - OFFLINE class: physical classroom, must not have a YouTube link.
   */
  private resolveYouTubeVideoId(
    classType: ClassType,
    youtubeUrlInput: string | null | undefined,
    existingVideoId?: string | null,
  ): string | null {
    if (classType === 'OFFLINE') {
      if (youtubeUrlInput && youtubeUrlInput.trim() !== '') {
        throw badRequest(
          ErrorCode.VALIDATION_ERROR,
          'OFFLINE classes take place in a physical classroom and cannot have a YouTube link.',
        );
      }
      return null;
    }

    // classType === 'LIVE'
    if (youtubeUrlInput !== undefined) {
      if (!youtubeUrlInput) {
        throw badRequest(
          ErrorCode.INVALID_YOUTUBE_LINK,
          'LIVE classes require a valid YouTube Live link (youtube.com or youtu.be).',
        );
      }
      return extractYouTubeVideoId(youtubeUrlInput);
    }

    if (existingVideoId) {
      return existingVideoId;
    }

    throw badRequest(
      ErrorCode.INVALID_YOUTUBE_LINK,
      'LIVE classes require a valid YouTube Live link (youtube.com or youtu.be).',
    );
  }

  private assertTimeRange(start: Date, end: Date) {
    if (end.getTime() <= start.getTime()) {
      throw badRequest(ErrorCode.VALIDATION_ERROR, 'End time must be later than start time.');
    }
    const durationMinutes = (end.getTime() - start.getTime()) / 60_000;
    if (durationMinutes > 720) {
      throw badRequest(ErrorCode.VALIDATION_ERROR, 'Class duration cannot exceed 12 hours.');
    }
  }

  /**
   * D-38: Detect overlapping non-cancelled classes for the same teacher OR the same batch:
   * (existing.scheduledStart < scheduledEnd) AND (existing.scheduledEnd > scheduledStart)
   */
  private async findConflicts(
    opts: {
      batchId: string;
      teacherUserId: string;
      scheduledStart: Date;
      scheduledEnd: Date;
      excludeClassId?: string;
    },
    tx: Prisma.TransactionClient | PrismaClient,
  ) {
    return tx.classSession.findMany({
      where: {
        ...(opts.excludeClassId ? { id: { not: opts.excludeClassId } } : {}),
        status: { not: 'CANCELLED' },
        scheduledStart: { lt: opts.scheduledEnd },
        scheduledEnd: { gt: opts.scheduledStart },
        OR: [{ batchId: opts.batchId }, { teacherUserId: opts.teacherUserId }],
      },
      include: {
        batch: { select: { name: true, code: true } },
        teacher: { select: { name: true, loginId: true } },
      },
    });
  }

  async create(
    actor: AuditActor & { id: string; role: Role },
    input: {
      title: string;
      description?: string | null;
      batchId: string;
      courseId: string;
      teacherUserId: string;
      classType: ClassType;
      scheduledStart: Date;
      scheduledEnd: Date;
      youtubeUrl?: string | null;
      isPublished: boolean;
      overrideConflicts?: boolean;
      overrideReason?: string | null;
    },
    ctx: AuditContext,
  ): Promise<ClassWithDetails> {
    this.assertTimeRange(input.scheduledStart, input.scheduledEnd);
    const youtubeVideoId = this.resolveYouTubeVideoId(input.classType, input.youtubeUrl);

    if (actor.role === 'TEACHER') {
      if (input.teacherUserId !== actor.id) {
        throw forbidden('Teachers can only schedule classes for themselves.');
      }
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, input.batchId);
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertValidRefs(
        { batchId: input.batchId, courseId: input.courseId, teacherUserId: input.teacherUserId },
        tx,
      );

      const conflicts = await this.findConflicts(
        {
          batchId: input.batchId,
          teacherUserId: input.teacherUserId,
          scheduledStart: input.scheduledStart,
          scheduledEnd: input.scheduledEnd,
        },
        tx,
      );

      let conflictOverrideReason: string | null = null;
      if (conflicts.length > 0) {
        if (actor.role !== 'ADMIN' || !input.overrideConflicts) {
          const details = conflicts.map((c) => ({
            classId: c.id,
            title: c.title,
            batch: `${c.batch.name} (${c.batch.code})`,
            teacher: `${c.teacher.name} (${c.teacher.loginId})`,
            scheduledStart: c.scheduledStart.toISOString(),
            scheduledEnd: c.scheduledEnd.toISOString(),
            conflictKind:
              c.batchId === input.batchId && c.teacherUserId === input.teacherUserId
                ? 'BATCH_AND_TEACHER'
                : c.batchId === input.batchId
                  ? 'BATCH'
                  : 'TEACHER',
          }));
          throw new (await import('../../lib/errors.js')).AppError(
            409,
            ErrorCode.SCHEDULE_CONFLICT,
            'Scheduling conflict detected for the selected teacher or batch.',
            details,
          );
        }

        const reason = input.overrideReason?.trim();
        if (!reason) {
          throw badRequest(
            ErrorCode.VALIDATION_ERROR,
            'An override reason is required when Admin overrides a scheduling conflict (D-38).',
          );
        }
        conflictOverrideReason = reason;
      }

      const created = await tx.classSession.create({
        data: {
          title: input.title,
          description: input.description ?? null,
          batchId: input.batchId,
          courseId: input.courseId,
          teacherUserId: input.teacherUserId,
          classType: input.classType,
          isPublished: input.isPublished,
          scheduledStart: input.scheduledStart,
          scheduledEnd: input.scheduledEnd,
          youtubeVideoId,
          conflictOverrideReason,
          createdById: actor.id,
        },
        include: classInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.CLASS_CREATED,
          entityType: 'ClassSession',
          entityId: created.id,
          after: {
            title: created.title,
            batchId: created.batchId,
            courseId: created.courseId,
            teacherUserId: created.teacherUserId,
            classType: created.classType,
            isPublished: created.isPublished,
            scheduledStart: created.scheduledStart.toISOString(),
            scheduledEnd: created.scheduledEnd.toISOString(),
            youtubeVideoId: created.youtubeVideoId,
          },
          context: ctx,
        },
        tx,
      );

      if (conflictOverrideReason) {
        await writeAudit(
          {
            actor,
            action: AuditAction.CLASS_CONFLICT_OVERRIDDEN,
            entityType: 'ClassSession',
            entityId: created.id,
            after: {
              overriddenClassIds: conflicts.map((c) => c.id),
            },
            reason: conflictOverrideReason,
            context: ctx,
          },
          tx,
        );
      }

      const now = new Date();
      const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      if (
        created.isPublished &&
        created.classType === 'LIVE' &&
        created.status === 'SCHEDULED' &&
        created.scheduledStart > now &&
        created.scheduledStart <= next24h
      ) {
        await notifyActiveBatchStudents(tx, {
          batchId: created.batchId,
          kind: 'UPCOMING_CLASS',
          title: `Upcoming online class: ${created.title}`,
          body: `Online class "${created.title}" starts within the next 24 hours.`,
          link: '/student/schedule',
          reference: created.id,
          dedupeKey: `UPCOMING_CLASS:${created.id}`,
        });
      }

      return created;
    });
  }

  async update(
    actor: AuditActor & { id: string; role: Role },
    classId: string,
    input: {
      title?: string;
      description?: string | null;
      batchId?: string;
      courseId?: string;
      teacherUserId?: string;
      classType?: ClassType;
      status?: ClassStatus;
      scheduledStart?: Date;
      scheduledEnd?: Date;
      youtubeUrl?: string | null;
      isPublished?: boolean;
      overrideConflicts?: boolean;
      overrideReason?: string | null;
    },
    ctx: AuditContext,
  ): Promise<ClassWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.classSession.findUnique({ where: { id: classId } });
      if (!existing) throw notFound('Class not found.');

      if (actor.role === 'TEACHER') {
        if (existing.teacherUserId !== actor.id) {
          throw forbidden('You can only modify classes assigned to you.');
        }
        await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.batchId);
      }

      const nextBatchId = input.batchId ?? existing.batchId;
      const nextCourseId = input.courseId ?? existing.courseId;
      const nextTeacherId = input.teacherUserId ?? existing.teacherUserId;
      const nextType = input.classType ?? existing.classType;
      const nextStart = input.scheduledStart ?? existing.scheduledStart;
      const nextEnd = input.scheduledEnd ?? existing.scheduledEnd;
      const nextStatus = input.status ?? existing.status;

      assertValidStatusTransition(existing.status, nextStatus, nextType);
      this.assertTimeRange(nextStart, nextEnd);
      const nextVideoId = this.resolveYouTubeVideoId(
        nextType,
        input.youtubeUrl,
        existing.youtubeVideoId,
      );

      await this.assertValidRefs(
        { batchId: nextBatchId, courseId: nextCourseId, teacherUserId: nextTeacherId },
        tx,
      );

      let conflictOverrideReason = existing.conflictOverrideReason;
      if (nextStatus !== 'CANCELLED') {
        const conflicts = await this.findConflicts(
          {
            batchId: nextBatchId,
            teacherUserId: nextTeacherId,
            scheduledStart: nextStart,
            scheduledEnd: nextEnd,
            excludeClassId: classId,
          },
          tx,
        );

        if (conflicts.length > 0) {
          if (actor.role !== 'ADMIN' || !input.overrideConflicts) {
            throw conflict(
              ErrorCode.SCHEDULE_CONFLICT,
              'Scheduling conflict detected for the selected teacher or batch.',
            );
          }
          const reason = input.overrideReason?.trim();
          if (!reason) {
            throw badRequest(
              ErrorCode.VALIDATION_ERROR,
              'An override reason is required when Admin overrides a scheduling conflict (D-38).',
            );
          }
          conflictOverrideReason = reason;
          await writeAudit(
            {
              actor,
              action: AuditAction.CLASS_CONFLICT_OVERRIDDEN,
              entityType: 'ClassSession',
              entityId: classId,
              after: { overriddenClassIds: conflicts.map((c) => c.id) },
              reason: conflictOverrideReason,
              context: ctx,
            },
            tx,
          );
        }
      }

      const updated = await tx.classSession.update({
        where: { id: classId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          batchId: nextBatchId,
          courseId: nextCourseId,
          teacherUserId: nextTeacherId,
          classType: nextType,
          status: nextStatus,
          ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
          scheduledStart: nextStart,
          scheduledEnd: nextEnd,
          youtubeVideoId: nextVideoId,
          conflictOverrideReason,
        },
        include: classInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.CLASS_UPDATED,
          entityType: 'ClassSession',
          entityId: classId,
          before: {
            title: existing.title,
            classType: existing.classType,
            status: existing.status,
            isPublished: existing.isPublished,
            scheduledStart: existing.scheduledStart.toISOString(),
            scheduledEnd: existing.scheduledEnd.toISOString(),
            youtubeVideoId: existing.youtubeVideoId,
          },
          after: {
            title: updated.title,
            classType: updated.classType,
            status: updated.status,
            isPublished: updated.isPublished,
            scheduledStart: updated.scheduledStart.toISOString(),
            scheduledEnd: updated.scheduledEnd.toISOString(),
            youtubeVideoId: updated.youtubeVideoId,
          },
          context: ctx,
        },
        tx,
      );

      return updated;
    });
  }

  private buildDayFilter(q: z.infer<typeof listClassesQuery>): Prisma.DateTimeFilter | undefined {
    if (q.day === 'today') {
      const { startUtc, endUtc } = getIstDayBoundsUtc(new Date(), 0);
      return { gte: startUtc, lt: endUtc };
    }
    if (q.day === 'tomorrow') {
      const { startUtc, endUtc } = getIstDayBoundsUtc(new Date(), 1);
      return { gte: startUtc, lt: endUtc };
    }
    if (q.day === 'upcoming') {
      const { startUtc } = getIstDayBoundsUtc(new Date(), 0);
      return { gte: startUtc };
    }
    if (q.from || q.to) {
      return {
        ...(q.from ? { gte: parseClassInstantUtc(q.from) } : {}),
        ...(q.to ? { lte: parseClassInstantUtc(q.to) } : {}),
      };
    }
    return undefined;
  }

  async listForAdmin(q: z.infer<typeof listClassesQuery>): Promise<ClassWithDetails[]> {
    const startFilter = this.buildDayFilter(q);
    return this.prisma.classSession.findMany({
      where: {
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.courseId ? { courseId: q.courseId } : {}),
        ...(q.teacherUserId ? { teacherUserId: q.teacherUserId } : {}),
        ...(q.classType ? { classType: q.classType } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.isPublished !== undefined ? { isPublished: q.isPublished } : {}),
        ...(startFilter ? { scheduledStart: startFilter } : {}),
      },
      include: classInclude,
      orderBy: [{ scheduledStart: 'asc' }],
    });
  }

  /**
   * Teacher schedule view (D-08 & Phase 3):
   * Sees classes of their assigned batches; can filter by batchId (must be assigned).
   */
  async listForTeacher(
    teacher: { id: string; role: Role },
    q: z.infer<typeof listClassesQuery>,
  ): Promise<ClassWithDetails[]> {
    if (q.batchId) {
      await Policy.assertTeacherAssignedToBatch(this.prisma, teacher, q.batchId);
    }
    const startFilter = this.buildDayFilter(q);
    return this.prisma.classSession.findMany({
      where: {
        batch: {
          status: { not: 'ARCHIVED' },
          batchTeachers: { some: { teacherUserId: teacher.id } },
        },
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.courseId ? { courseId: q.courseId } : {}),
        ...(q.classType ? { classType: q.classType } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.isPublished !== undefined ? { isPublished: q.isPublished } : {}),
        ...(startFilter ? { scheduledStart: startFilter } : {}),
      },
      include: classInclude,
      orderBy: [{ scheduledStart: 'asc' }],
    });
  }

  /**
   * Student schedule view (D-10 & D-13):
   * Sees ONLY published (`isPublished = true`) classes of batches where the student has an ACTIVE enrolment.
   */
  async listForStudent(
    student: { id: string; role: Role },
    q: z.infer<typeof listClassesQuery>,
  ): Promise<ClassWithDetails[]> {
    if (q.batchId) {
      await Policy.assertStudentEnrolledInBatch(this.prisma, student, q.batchId);
    }
    const startFilter = this.buildDayFilter(q);
    return this.prisma.classSession.findMany({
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
        ...(q.classType ? { classType: q.classType } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(startFilter ? { scheduledStart: startFilter } : {}),
      },
      include: classInclude,
      orderBy: [{ scheduledStart: 'asc' }],
    });
  }

  /**
   * D-16: Strict forward-only class status transitions.
   * Only assigned teacher or Admin can change status. Nothing changes automatically.
   * Admin ending a LIVE class a teacher forgot to end must provide a reason (audit-logged).
   */
  async changeStatus(
    actor: AuditActor & { id: string; role: Role },
    classId: string,
    input: { status: ClassStatus; reason?: string | null },
    ctx: AuditContext,
  ): Promise<ClassWithDetails> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.classSession.findUnique({ where: { id: classId } });
      if (!existing) throw notFound('Class not found.');

      if (actor.role === 'TEACHER') {
        await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.batchId);
      }

      assertValidStatusTransition(existing.status, input.status, existing.classType);

      const trimmedReason = input.reason?.trim() || null;
      if (
        actor.role === 'ADMIN' &&
        existing.status === 'LIVE' &&
        (input.status === 'COMPLETED' || input.status === 'CANCELLED') &&
        !trimmedReason
      ) {
        throw badRequest(
          ErrorCode.VALIDATION_ERROR,
          'Admin must provide a reason when ending or cancelling a LIVE class (D-16).',
        );
      }

      const now = new Date();
      const updated = await tx.classSession.update({
        where: { id: classId },
        data: {
          status: input.status,
          ...(input.status === 'LIVE' && !existing.liveStartedAt ? { liveStartedAt: now } : {}),
          ...(input.status === 'COMPLETED' || input.status === 'CANCELLED'
            ? { liveEndedAt: now }
            : {}),
          ...(trimmedReason ? { statusChangeReason: trimmedReason } : {}),
        },
        include: classInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.CLASS_STATUS_CHANGED,
          entityType: 'ClassSession',
          entityId: classId,
          before: { status: existing.status },
          after: { status: updated.status },
          reason: trimmedReason,
          context: ctx,
        },
        tx,
      );

      if (updated.status === 'LIVE') {
        await notifyClassLiveNow(tx, updated);
      }

      return updated;
    });
  }

  /**
   * D-14 & D-15: Student joins a LIVE published class for an ACTIVE enrolled batch.
   * - Unique by (classId, studentUserId); keeps the FIRST joinedAt timestamp.
   * - Repeat clicks do NOT create duplicates and do NOT overwrite joinedAt.
   * - Works ONLY while classType === LIVE and status === LIVE.
   */
  async joinClass(
    student: { id: string; role: Role },
    classId: string,
    ctx: AuditContext,
  ) {
    const cls = await this.prisma.classSession.findUnique({
      where: { id: classId },
      include: classInclude,
    });
    if (!cls) throw notFound('Class not found.');

    await Policy.assertStudentEnrolledInBatch(this.prisma, student, cls.batchId);

    if (!cls.isPublished) {
      throw forbidden('This class is not published.');
    }
    if (cls.classType !== 'LIVE') {
      throw badRequest(
        ErrorCode.OFFLINE_CLASS_NO_JOIN,
        'Offline classes do not support online Join (D-15).',
      );
    }
    if (cls.status !== 'LIVE') {
      throw badRequest(
        ErrorCode.CLASS_NOT_LIVE,
        'You can join this class only while it is LIVE (D-15).',
      );
    }
    if (!cls.youtubeVideoId) {
      throw badRequest(ErrorCode.INVALID_YOUTUBE_LINK, 'Class has no valid YouTube video ID.');
    }

    const existingJoin = await this.prisma.classJoin.findUnique({
      where: { classId_studentUserId: { classId, studentUserId: student.id } },
    });

    const join = await this.prisma.classJoin.upsert({
      where: { classId_studentUserId: { classId, studentUserId: student.id } },
      create: {
        classId,
        studentUserId: student.id,
        ip: ctx.ip?.slice(0, 64) ?? null,
        userAgent: ctx.userAgent?.slice(0, 400) ?? null,
      },
      update: {},
    });

    return {
      join: {
        id: join.id,
        classId: join.classId,
        studentUserId: join.studentUserId,
        joinedAt: join.joinedAt.toISOString(),
        alreadyJoined: Boolean(existingJoin),
      },
      player: {
        classId: cls.id,
        title: cls.title,
        classType: cls.classType,
        status: cls.status,
        embedUrl: toYouTubeNoCookieEmbedUrl(cls.youtubeVideoId),
      },
    };
  }

  /**
   * D-14: Returns youtube-nocookie.com embed URL ONLY to an actively enrolled student
   * for a published LIVE class while status === LIVE.
   */
  async getStudentPlayer(student: { id: string; role: Role }, classId: string) {
    const cls = await this.prisma.classSession.findUnique({
      where: { id: classId },
      include: classInclude,
    });
    if (!cls) throw notFound('Class not found.');

    await Policy.assertStudentEnrolledInBatch(this.prisma, student, cls.batchId);

    if (!cls.isPublished) {
      throw forbidden('This class is not published.');
    }
    if (cls.classType !== 'LIVE') {
      throw badRequest(ErrorCode.OFFLINE_CLASS_NO_JOIN, 'Offline classes have no video player.');
    }

    let videoId: string | null = null;
    if (cls.status === 'LIVE') {
      videoId = cls.youtubeVideoId;
    } else if (cls.status === 'COMPLETED') {
      const publishedRecording = await this.prisma.recordedLecture.findFirst({
        where: { classId: cls.id, isPublished: true },
        orderBy: { createdAt: 'desc' },
      });
      if (!publishedRecording) {
        throw badRequest(
          ErrorCode.CLASS_NOT_LIVE,
          'Class has ended and no recording has been published yet (D-14).',
        );
      }
      videoId = publishedRecording.youtubeVideoId;
    } else {
      // SCHEDULED or CANCELLED
      throw badRequest(
        ErrorCode.CLASS_NOT_LIVE,
        'Player is available only while the class is LIVE or after a recording is published (D-14).',
      );
    }

    if (!videoId) {
      throw badRequest(ErrorCode.INVALID_YOUTUBE_LINK, 'Class has no valid YouTube video ID.');
    }

    const join = await this.prisma.classJoin.findUnique({
      where: { classId_studentUserId: { classId, studentUserId: student.id } },
    });

    return {
      classId: cls.id,
      title: cls.title,
      status: cls.status,
      embedUrl: toYouTubeNoCookieEmbedUrl(videoId),
      joinedAt: join?.joinedAt.toISOString() ?? null,
    };
  }

  /**
   * Teacher (assigned batch only) or Admin views student join evidence for a class (D-15).
   */
  async listJoins(actor: { id: string; role: Role }, classId: string) {
    const cls = await this.prisma.classSession.findUnique({ where: { id: classId } });
    if (!cls) throw notFound('Class not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, cls.batchId);
    }

    const joins = await this.prisma.classJoin.findMany({
      where: { classId },
      include: {
        student: { select: { id: true, loginId: true, name: true } },
      },
      orderBy: [{ joinedAt: 'asc' }],
    });

    return {
      classId: cls.id,
      title: cls.title,
      status: cls.status,
      totalJoins: joins.length,
      joins: joins.map((j) => ({
        id: j.id,
        studentUserId: j.studentUserId,
        loginId: j.student.loginId,
        name: j.student.name,
        joinedAt: j.joinedAt.toISOString(),
      })),
    };
  }

  /**
   * Phase 4: Teacher (assigned batch) or Admin publishes the recording of a LIVE class
   * as a RecordedLecture using the exact same stored YouTube video ID.
   */
  async publishRecording(
    actor: AuditActor & { id: string; role: Role },
    classId: string,
    input: z.infer<typeof publishRecordingSchema>,
    ctx: AuditContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const cls = await tx.classSession.findUnique({
        where: { id: classId },
        include: classInclude,
      });
      if (!cls) throw notFound('Class not found.');

      if (actor.role === 'TEACHER') {
        await Policy.assertTeacherAssignedToBatch(this.prisma, actor, cls.batchId);
      }

      if (cls.classType !== 'LIVE' || !cls.youtubeVideoId) {
        throw badRequest(
          ErrorCode.INVALID_YOUTUBE_LINK,
          'Only LIVE classes with a YouTube video ID can be published as a recording.',
        );
      }
      if (cls.status === 'CANCELLED') {
        throw badRequest(
          ErrorCode.INVALID_STATUS_TRANSITION,
          'Cannot publish a recording for a cancelled class.',
        );
      }

      const defaultDuration = Math.max(
        1,
        Math.round((cls.scheduledEnd.getTime() - cls.scheduledStart.getTime()) / 60_000),
      );
      const now = new Date();
      const created = await tx.recordedLecture.create({
        data: {
          title: input.title ?? `${cls.title} (Recording)`,
          description: input.description ?? cls.description ?? null,
          batchId: cls.batchId,
          courseId: cls.courseId,
          classId: cls.id,
          uploadedById: actor.id,
          youtubeVideoId: cls.youtubeVideoId,
          durationMinutes: input.durationMinutes ?? defaultDuration,
          isPublished: true,
          publishedAt: now,
        },
        include: {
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
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.CLASS_RECORDING_PUBLISHED,
          entityType: 'RecordedLecture',
          entityId: created.id,
          after: {
            classId: cls.id,
            batchId: cls.batchId,
            youtubeVideoId: created.youtubeVideoId,
            isPublished: created.isPublished,
          },
          context: ctx,
        },
        tx,
      );

      return {
        id: created.id,
        title: created.title,
        description: created.description,
        batchId: created.batchId,
        courseId: created.courseId,
        classId: created.classId,
        youtubeVideoId: created.youtubeVideoId,
        embedUrl: toYouTubeNoCookieEmbedUrl(created.youtubeVideoId),
        durationMinutes: created.durationMinutes,
        isPublished: created.isPublished,
        publishedAt: created.publishedAt?.toISOString() ?? null,
        batch: created.batch,
        course: created.course,
        class: created.class
          ? {
              id: created.class.id,
              title: created.class.title,
              scheduledStart: created.class.scheduledStart.toISOString(),
              classType: created.class.classType,
            }
          : null,
        uploadedBy: created.uploadedBy,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      };
    });
  }
}

function idParam(raw: unknown): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound('Class not found.');
  return parsed.data;
}

export function classRoutes(deps: AppDeps): RouteDef[] {
  const svc = new ClassesService(deps.prisma);

  return [
    // Admin schedule routes
    {
      method: 'post',
      path: '/admin/classes',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = adminCreateClassSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.create(actor, body, auditContext(req));
        sendOk(res, toClassDto(created), { status: 201, message: 'Class scheduled.' });
      },
    },
    {
      method: 'get',
      path: '/admin/classes',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listClassesQuery.parse(req.query);
        const items = await svc.listForAdmin(q);
        sendOk(res, items.map(toClassDto));
      },
    },
    {
      method: 'patch',
      path: '/admin/classes/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = adminUpdateClassSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.update(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toClassDto(updated), { message: 'Class updated.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/classes/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = changeStatusSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.changeStatus(
          actor,
          idParam(req.params.id),
          body,
          auditContext(req),
        );
        sendOk(res, toClassDto(updated), { message: 'Class status updated.' });
      },
    },
    {
      method: 'get',
      path: '/admin/classes/:id/joins',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const data = await svc.listJoins(user, idParam(req.params.id));
        sendOk(res, data);
      },
    },
    {
      method: 'post',
      path: '/admin/classes/:id/publish-recording',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = publishRecordingSchema.parse(req.body ?? {});
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.publishRecording(
          actor,
          idParam(req.params.id),
          body,
          auditContext(req),
        );
        sendOk(res, created, { status: 201, message: 'Class recording published.' });
      },
    },

    // Teacher schedule routes (assigned scope only; cannot override conflicts)
    {
      method: 'post',
      path: '/teacher/classes',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = teacherCreateClassSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.create(
          actor,
          { ...body, teacherUserId: user.id },
          auditContext(req),
        );
        sendOk(res, toClassDto(created), { status: 201, message: 'Class scheduled.' });
      },
    },
    {
      method: 'get',
      path: '/teacher/classes',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const q = listClassesQuery.parse(req.query);
        const { user } = authOf(req);
        const items = await svc.listForTeacher(user, q);
        sendOk(res, items.map(toClassDto));
      },
    },
    {
      method: 'patch',
      path: '/teacher/classes/:id',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = teacherUpdateClassSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.update(actor, idParam(req.params.id), body, auditContext(req));
        sendOk(res, toClassDto(updated), { message: 'Class updated.' });
      },
    },
    {
      method: 'patch',
      path: '/teacher/classes/:id/status',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = changeStatusSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.changeStatus(
          actor,
          idParam(req.params.id),
          body,
          auditContext(req),
        );
        sendOk(res, toClassDto(updated), { message: 'Class status updated.' });
      },
    },
    {
      method: 'get',
      path: '/teacher/classes/:id/joins',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const data = await svc.listJoins(user, idParam(req.params.id));
        sendOk(res, data);
      },
    },
    {
      method: 'post',
      path: '/teacher/classes/:id/publish-recording',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = publishRecordingSchema.parse(req.body ?? {});
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.publishRecording(
          actor,
          idParam(req.params.id),
          body,
          auditContext(req),
        );
        sendOk(res, created, { status: 201, message: 'Class recording published.' });
      },
    },

    // Student schedule & live join/player routes (published classes of active enrolments only)
    {
      method: 'get',
      path: '/student/schedule',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const q = listClassesQuery.parse(req.query);
        const { user } = authOf(req);
        const items = await svc.listForStudent(user, q);
        sendOk(res, items.map(toStudentClassDto));
      },
    },
    {
      method: 'post',
      path: '/student/classes/:id/join',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const result = await svc.joinClass(user, idParam(req.params.id), auditContext(req));
        sendOk(res, result, { message: 'Joined live class.' });
      },
    },
    {
      method: 'get',
      path: '/student/classes/:id/player',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const result = await svc.getStudentPlayer(user, idParam(req.params.id));
        sendOk(res, result);
      },
    },
  ];
}
