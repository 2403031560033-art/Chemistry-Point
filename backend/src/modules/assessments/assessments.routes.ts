import { randomUUID } from 'node:crypto';
import {
  Prisma,
  type AssessmentType,
  type PrismaClient,
  type Role,
} from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { buildCsv } from '../../lib/csv.js';
import { ErrorCode, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import {
  SIGNED_URL_EXPIRES_IN_SECONDS,
  validateQuestionImageBuffer,
} from '../../lib/file-validation.js';
import { sendOk } from '../../lib/http.js';
import { parseMultipartRequest } from '../../lib/multipart.js';
import { createStorageFromEnv, type StorageProvider } from '../../lib/supabase-storage.js';
import { parseClassInstantUtc } from '../../lib/time.js';
import { Policy } from '../../policy/index.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import {
  notifyActiveBatchStudents,
  notifyAssessmentResultPublished,
  notifyQuizOpened,
} from '../notifications/notifications.service.js';
import { uuidParam } from '../users/users.schemas.js';
import { finalizeAttempt, sweepExpiredAttempts } from './assessments.grading.js';

const ADMIN_ONLY = access(['ADMIN']);
const TEACHER_ONLY = access(['TEACHER']);
const STUDENT_ONLY = access(['STUDENT']);

const assessmentTypeEnum = z.enum(['TEST', 'QUIZ', 'SUBJECTIVE']);
const assessmentStatusEnum = z.enum(['DRAFT', 'PUBLISHED', 'CLOSED']);

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const optionalDateTime = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      const d = parseClassInstantUtc(v);
      if (Number.isNaN(d.getTime())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid date/time format.' });
        return z.NEVER;
      }
      return d;
    })
    .nullable()
    .optional(),
);

const createAssessmentSchema = z
  .object({
    type: assessmentTypeEnum,
    title: z.string().trim().min(1, 'Assessment title is required.').max(160),
    description: optionalText(1000),
    topic: optionalText(160),
    batchId: z.string().uuid('Select a valid batch.'),
    courseId: z.string().uuid('Select a valid course.'),
    startAt: optionalDateTime,
    durationMinutes: z.coerce.number().int().min(1).max(480).nullable().optional(),
    negativeMarkingEnabled: z.boolean().default(false),
    marksPerCorrect: z.coerce.number().int().min(1).max(100).default(4),
    negativeMarksPerWrong: z.coerce.number().int().min(0).max(50).default(0),
  })
  .strict();

const updateAssessmentSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: optionalText(1000),
    topic: optionalText(160),
    startAt: optionalDateTime,
    durationMinutes: z.coerce.number().int().min(1).max(480).nullable().optional(),
    negativeMarkingEnabled: z.boolean().optional(),
    marksPerCorrect: z.coerce.number().int().min(1).max(100).optional(),
    negativeMarksPerWrong: z.coerce.number().int().min(0).max(50).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const questionBodySchema = z
  .object({
    prompt: z.string().trim().min(1, 'Question prompt is required.').max(2000),
    options: z
      .array(z.string().trim().min(1, 'Option text cannot be empty.').max(500))
      .min(2, 'Provide at least 2 options.')
      .max(6, 'Maximum 6 options allowed.'),
    correctOptionIndex: z.coerce.number().int().min(0),
    marks: z.coerce.number().int().min(1).max(100).nullable().optional(),
  })
  .strict()
  .refine((v) => v.correctOptionIndex < v.options.length, {
    path: ['correctOptionIndex'],
    message: 'Correct option index is out of range.',
  });

const updateQuestionSchema = z
  .object({
    prompt: z.string().trim().min(1).max(2000).optional(),
    options: z.array(z.string().trim().min(1).max(500)).min(2).max(6).optional(),
    correctOptionIndex: z.coerce.number().int().min(0).optional(),
    marks: z.coerce.number().int().min(1).max(100).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const grantReattemptSchema = z
  .object({
    studentUserId: z.string().uuid('Select a valid student.'),
    reason: z.string().trim().min(3, 'A reason (at least 3 characters) is required.').max(500),
    windowHours: z.coerce.number().int().min(1).max(168).default(24),
  })
  .strict();

const saveAnswersSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            questionId: z.string().uuid(),
            selectedOptionIndex: z.coerce.number().int().min(0).max(5).nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

const listAssessmentsQuery = z.object({
  batchId: z.string().uuid().optional(),
  type: assessmentTypeEnum.optional(),
  status: assessmentStatusEnum.optional(),
});

const assessmentSummaryInclude = {
  batch: { select: { id: true, name: true, code: true, examTrack: true, type: true } },
  course: { select: { id: true, title: true } },
  createdBy: { select: { id: true, loginId: true, name: true, role: true } },
  _count: { select: { questions: true, attempts: true } },
} satisfies Prisma.AssessmentInclude;

type AssessmentSummary = Prisma.AssessmentGetPayload<{ include: typeof assessmentSummaryInclude }>;

function toStaffAssessmentDto(a: AssessmentSummary) {
  const graceEndAt =
    a.type === 'SUBJECTIVE' && a.endAt
      ? new Date(a.endAt.getTime() + a.graceMinutes * 60_000).toISOString()
      : null;
  return {
    id: a.id,
    type: a.type,
    status: a.status,
    title: a.title,
    description: a.description,
    topic: a.topic,
    batchId: a.batchId,
    courseId: a.courseId,
    startAt: a.startAt?.toISOString() ?? null,
    durationMinutes: a.durationMinutes,
    endAt: a.endAt?.toISOString() ?? null,
    graceMinutes: a.graceMinutes,
    graceEndAt,
    negativeMarkingEnabled: a.negativeMarkingEnabled,
    marksPerCorrect: a.marksPerCorrect,
    negativeMarksPerWrong: a.negativeMarksPerWrong,
    publishedAt: a.publishedAt?.toISOString() ?? null,
    closedAt: a.closedAt?.toISOString() ?? null,
    resultsPublished: a.resultsPublished,
    resultsPublishedAt: a.resultsPublishedAt?.toISOString() ?? null,
    questionCount: a._count.questions,
    attemptCount: a._count.attempts,
    isLocked: a._count.attempts > 0,
    batch: a.batch,
    course: a.course,
    createdBy: a.createdBy,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageProvider,
  ) {}

  private assertExamTrackRules(params: {
    examTrack: string;
    type: AssessmentType;
    negativeMarkingEnabled: boolean;
    negativeMarksPerWrong: number;
  }) {
    if (params.type === 'QUIZ' && params.examTrack === 'BOARDS') {
      throw badRequest(
        ErrorCode.QUIZ_NOT_ALLOWED_FOR_BOARDS,
        'Quizzes are allowed only for JEE or NEET batches (not BOARDS).',
      );
    }
    if (
      (params.negativeMarkingEnabled || params.negativeMarksPerWrong > 0) &&
      params.examTrack === 'BOARDS'
    ) {
      throw badRequest(
        ErrorCode.NEGATIVE_MARKING_NOT_ALLOWED,
        'Negative marking is allowed only for JEE or NEET batches (not BOARDS).',
      );
    }
    if (params.type === 'SUBJECTIVE' && (params.negativeMarkingEnabled || params.negativeMarksPerWrong > 0)) {
      throw badRequest(
        ErrorCode.NEGATIVE_MARKING_NOT_ALLOWED,
        'Negative marking is not applicable to subjective tests.',
      );
    }
    if (!params.negativeMarkingEnabled && params.negativeMarksPerWrong > 0) {
      throw badRequest(
        ErrorCode.VALIDATION_ERROR,
        'negativeMarksPerWrong must be 0 when negative marking is disabled.',
      );
    }
  }

  private resolveTiming(params: {
    type: AssessmentType;
    startAt: Date | null;
    durationMinutes: number | null;
  }): { startAt: Date | null; durationMinutes: number | null; endAt: Date | null; graceMinutes: number } {
    if (params.type === 'TEST' || params.type === 'SUBJECTIVE') {
      if (!params.startAt || !params.durationMinutes) {
        throw badRequest(
          ErrorCode.VALIDATION_ERROR,
          `${params.type} assessments require both startAt and durationMinutes.`,
        );
      }
      const endAt = new Date(params.startAt.getTime() + params.durationMinutes * 60_000);
      return {
        startAt: params.startAt,
        durationMinutes: params.durationMinutes,
        endAt,
        graceMinutes: params.type === 'SUBJECTIVE' ? 15 : 0,
      };
    }
    // QUIZ: no fixed start time; optional duration
    return {
      startAt: null,
      durationMinutes: params.durationMinutes ?? null,
      endAt: null,
      graceMinutes: 0,
    };
  }

  private async assertCanManage(
    actor: { id: string; role: Role },
    assessmentId: string,
  ) {
    const assessment = await this.prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: {
        batch: { select: { id: true, name: true, code: true, examTrack: true, type: true } },
        course: { select: { id: true, title: true } },
        createdBy: { select: { id: true, loginId: true, name: true, role: true } },
        _count: { select: { questions: true, attempts: true } },
      },
    });
    if (!assessment) throw notFound('Assessment not found.');
    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, assessment.batchId);
    }
    return assessment;
  }

  async create(
    actor: AuditActor & { id: string; role: Role },
    input: z.infer<typeof createAssessmentSchema>,
    ctx: AuditContext,
  ) {
    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, input.batchId);
    }

    const batch = await this.prisma.batch.findUnique({
      where: { id: input.batchId },
      select: { id: true, status: true, examTrack: true },
    });
    if (!batch || batch.status === 'ARCHIVED') {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected batch does not exist or is archived.');
    }

    const batchCourse = await this.prisma.batchCourse.findUnique({
      where: { batchId_courseId: { batchId: input.batchId, courseId: input.courseId } },
    });
    if (!batchCourse) {
      throw badRequest(
        ErrorCode.INVALID_REFERENCE,
        'Selected course is not linked to the chosen batch.',
      );
    }

    const negWrong = input.negativeMarkingEnabled ? input.negativeMarksPerWrong : 0;
    this.assertExamTrackRules({
      examTrack: batch.examTrack,
      type: input.type,
      negativeMarkingEnabled: input.negativeMarkingEnabled,
      negativeMarksPerWrong: input.negativeMarksPerWrong,
    });

    const timing = this.resolveTiming({
      type: input.type,
      startAt: input.startAt ?? null,
      durationMinutes: input.durationMinutes ?? null,
    });

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.assessment.create({
        data: {
          type: input.type,
          status: 'DRAFT',
          title: input.title,
          description: input.description ?? null,
          topic: input.topic ?? null,
          batchId: input.batchId,
          courseId: input.courseId,
          createdById: actor.id,
          startAt: timing.startAt,
          durationMinutes: timing.durationMinutes,
          endAt: timing.endAt,
          graceMinutes: timing.graceMinutes,
          negativeMarkingEnabled: input.negativeMarkingEnabled,
          marksPerCorrect: input.marksPerCorrect,
          negativeMarksPerWrong: negWrong,
        },
        include: assessmentSummaryInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_CREATED,
          entityType: 'Assessment',
          entityId: created.id,
          after: {
            type: created.type,
            title: created.title,
            batchId: created.batchId,
            examTrack: batch.examTrack,
            negativeMarkingEnabled: created.negativeMarkingEnabled,
            marksPerCorrect: created.marksPerCorrect,
            negativeMarksPerWrong: created.negativeMarksPerWrong,
          },
          context: ctx,
        },
        tx,
      );

      return toStaffAssessmentDto(created);
    });
  }

  async listForStaff(actor: { id: string; role: Role }, q: z.infer<typeof listAssessmentsQuery>) {
    if (actor.role === 'TEACHER' && q.batchId) {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, q.batchId);
    }

    const items = await this.prisma.assessment.findMany({
      where: {
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.type ? { type: q.type } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(actor.role === 'TEACHER'
          ? {
              batch: {
                status: { not: 'ARCHIVED' },
                batchTeachers: { some: { teacherUserId: actor.id } },
              },
            }
          : {}),
      },
      include: assessmentSummaryInclude,
      orderBy: [{ createdAt: 'desc' }],
    });

    return items.map(toStaffAssessmentDto);
  }

  async getForStaff(actor: { id: string; role: Role }, assessmentId: string) {
    const assessment = await this.assertCanManage(actor, assessmentId);
    const [questions, grants] = await Promise.all([
      this.prisma.assessmentQuestion.findMany({
        where: { assessmentId },
        orderBy: [{ orderIndex: 'asc' }],
      }),
      this.prisma.assessmentReattemptGrant.findMany({
        where: { assessmentId },
        include: {
          student: { select: { id: true, loginId: true, name: true } },
          grantedBy: { select: { id: true, loginId: true, name: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
      }),
    ]);

    return {
      ...toStaffAssessmentDto(assessment),
      questions: questions.map((q) => ({
        id: q.id,
        orderIndex: q.orderIndex,
        prompt: q.prompt,
        options: q.options as string[],
        correctOptionIndex: q.correctOptionIndex,
        marks: q.marks,
        modelAnswer: q.modelAnswer,
        markingChecklist: q.markingChecklist,
        hasImage: Boolean(q.imagePath),
        imageOriginalName: q.imageOriginalName,
      })),
      reattemptGrants: grants.map((g) => ({
        id: g.id,
        student: g.student,
        grantedBy: g.grantedBy,
        reason: g.reason,
        windowStartAt: g.windowStartAt.toISOString(),
        windowEndAt: g.windowEndAt.toISOString(),
        consumedAt: g.consumedAt?.toISOString() ?? null,
      })),
    };
  }

  async update(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    input: z.infer<typeof updateAssessmentSchema>,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);

    const touchingMarks =
      input.marksPerCorrect !== undefined ||
      input.negativeMarkingEnabled !== undefined ||
      input.negativeMarksPerWrong !== undefined;

    if (existing._count.attempts > 0 && touchingMarks) {
      throw badRequest(
        ErrorCode.ASSESSMENT_LOCKED,
        'Questions and marks are locked once any student attempt exists.',
      );
    }

    const nextNegEnabled = input.negativeMarkingEnabled ?? existing.negativeMarkingEnabled;
    const nextNegWrong =
      input.negativeMarksPerWrong !== undefined
        ? input.negativeMarksPerWrong
        : nextNegEnabled
          ? existing.negativeMarksPerWrong
          : 0;

    this.assertExamTrackRules({
      examTrack: existing.batch.examTrack,
      type: existing.type,
      negativeMarkingEnabled: nextNegEnabled,
      negativeMarksPerWrong: nextNegWrong,
    });

    const timing = this.resolveTiming({
      type: existing.type,
      startAt: input.startAt !== undefined ? input.startAt : existing.startAt,
      durationMinutes:
        input.durationMinutes !== undefined ? input.durationMinutes : existing.durationMinutes,
    });

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessment.update({
        where: { id: assessmentId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.topic !== undefined ? { topic: input.topic } : {}),
          startAt: timing.startAt,
          durationMinutes: timing.durationMinutes,
          endAt: timing.endAt,
          graceMinutes: timing.graceMinutes,
          negativeMarkingEnabled: nextNegEnabled,
          ...(input.marksPerCorrect !== undefined ? { marksPerCorrect: input.marksPerCorrect } : {}),
          negativeMarksPerWrong: nextNegEnabled ? nextNegWrong : 0,
        },
        include: assessmentSummaryInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_UPDATED,
          entityType: 'Assessment',
          entityId: assessmentId,
          before: { title: existing.title, marksPerCorrect: existing.marksPerCorrect },
          after: { title: updated.title, marksPerCorrect: updated.marksPerCorrect },
          context: ctx,
        },
        tx,
      );

      return toStaffAssessmentDto(updated);
    });
  }

  async publish(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);
    if (existing.status === 'PUBLISHED') {
      return toStaffAssessmentDto(existing);
    }
    if (existing.status === 'CLOSED') {
      throw badRequest(ErrorCode.INVALID_STATUS_TRANSITION, 'Closed assessments cannot be re-published.');
    }
    if (existing._count.questions === 0) {
      throw badRequest(
        ErrorCode.VALIDATION_ERROR,
        'Add at least one question before publishing this assessment.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessment.update({
        where: { id: assessmentId },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
        include: assessmentSummaryInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_PUBLISHED,
          entityType: 'Assessment',
          entityId: assessmentId,
          before: { status: existing.status },
          after: { status: updated.status },
          context: ctx,
        },
        tx,
      );

      if (updated.type === 'QUIZ') {
        await notifyQuizOpened(tx, updated);
      } else if (
        (updated.type === 'TEST' || updated.type === 'SUBJECTIVE') &&
        updated.startAt
      ) {
        const now = new Date();
        const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        if (updated.startAt > now && updated.startAt <= next24h) {
          await notifyActiveBatchStudents(tx, {
            batchId: updated.batchId,
            kind: 'UPCOMING_TEST',
            title: `Upcoming test: ${updated.title}`,
            body: `Your test "${updated.title}" is scheduled to start within 24 hours.`,
            link: '/student/assessments',
            reference: updated.id,
            dedupeKey: `UPCOMING_TEST:${updated.id}`,
          });
        }
      }

      return toStaffAssessmentDto(updated);
    });
  }

  async close(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);
    if (existing.status === 'CLOSED') {
      return toStaffAssessmentDto(existing);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessment.update({
        where: { id: assessmentId },
        data: { status: 'CLOSED', closedAt: new Date() },
        include: assessmentSummaryInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_CLOSED,
          entityType: 'Assessment',
          entityId: assessmentId,
          before: { status: existing.status },
          after: { status: updated.status },
          context: ctx,
        },
        tx,
      );

      return toStaffAssessmentDto(updated);
    });
  }

  async addQuestion(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    input: z.infer<typeof questionBodySchema>,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);
    if (existing._count.attempts > 0) {
      throw badRequest(
        ErrorCode.ASSESSMENT_LOCKED,
        'Questions are locked once any student attempt exists.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const maxOrder = await tx.assessmentQuestion.aggregate({
        where: { assessmentId },
        _max: { orderIndex: true },
      });
      const nextIndex = (maxOrder._max.orderIndex ?? 0) + 1;

      const created = await tx.assessmentQuestion.create({
        data: {
          assessmentId,
          orderIndex: nextIndex,
          prompt: input.prompt,
          options: input.options,
          correctOptionIndex: input.correctOptionIndex,
          marks: input.marks ?? null,
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_QUESTION_ADDED,
          entityType: 'AssessmentQuestion',
          entityId: created.id,
          after: { assessmentId, orderIndex: created.orderIndex, marks: created.marks },
          context: ctx,
        },
        tx,
      );

      return {
        id: created.id,
        orderIndex: created.orderIndex,
        prompt: created.prompt,
        options: created.options as string[],
        correctOptionIndex: created.correctOptionIndex,
        marks: created.marks,
        hasImage: false,
      };
    });
  }

  async updateQuestion(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    questionId: string,
    input: z.infer<typeof updateQuestionSchema>,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);
    if (existing._count.attempts > 0) {
      throw badRequest(
        ErrorCode.ASSESSMENT_LOCKED,
        'Questions are locked once any student attempt exists.',
      );
    }

    const q = await this.prisma.assessmentQuestion.findFirst({
      where: { id: questionId, assessmentId },
    });
    if (!q) throw notFound('Question not found.');

    const nextOptions = input.options ?? (q.options as string[]);
    const nextCorrect = input.correctOptionIndex ?? q.correctOptionIndex;
    if (nextCorrect >= nextOptions.length) {
      throw badRequest(ErrorCode.VALIDATION_ERROR, 'Correct option index is out of range.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessmentQuestion.update({
        where: { id: questionId },
        data: {
          ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
          ...(input.options !== undefined ? { options: input.options } : {}),
          ...(input.correctOptionIndex !== undefined
            ? { correctOptionIndex: input.correctOptionIndex }
            : {}),
          ...(input.marks !== undefined ? { marks: input.marks } : {}),
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_QUESTION_UPDATED,
          entityType: 'AssessmentQuestion',
          entityId: questionId,
          after: { assessmentId, marks: updated.marks },
          context: ctx,
        },
        tx,
      );

      return {
        id: updated.id,
        orderIndex: updated.orderIndex,
        prompt: updated.prompt,
        options: updated.options as string[],
        correctOptionIndex: updated.correctOptionIndex,
        marks: updated.marks,
        hasImage: Boolean(updated.imagePath),
      };
    });
  }

  async deleteQuestion(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    questionId: string,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);
    if (existing._count.attempts > 0) {
      throw badRequest(
        ErrorCode.ASSESSMENT_LOCKED,
        'Questions are locked once any student attempt exists.',
      );
    }

    const q = await this.prisma.assessmentQuestion.findFirst({
      where: { id: questionId, assessmentId },
    });
    if (!q) throw notFound('Question not found.');

    await this.prisma.$transaction(async (tx) => {
      await tx.assessmentQuestion.delete({ where: { id: questionId } });
      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_QUESTION_DELETED,
          entityType: 'AssessmentQuestion',
          entityId: questionId,
          before: { assessmentId, orderIndex: q.orderIndex },
          context: ctx,
        },
        tx,
      );
    });

    if (q.imagePath) {
      await this.storage.deleteObject(q.imagePath).catch(() => undefined);
    }
  }

  async uploadQuestionImage(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    questionId: string,
    file: { filename: string; buffer: Buffer },
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);
    if (existing._count.attempts > 0) {
      throw badRequest(
        ErrorCode.ASSESSMENT_LOCKED,
        'Questions are locked once any student attempt exists.',
      );
    }

    const q = await this.prisma.assessmentQuestion.findFirst({
      where: { id: questionId, assessmentId },
    });
    if (!q) throw notFound('Question not found.');

    const validated = validateQuestionImageBuffer(file.buffer, file.filename);
    const newPath = `assessments/${assessmentId}/${randomUUID()}.${validated.ext}`;

    await this.storage.uploadObject(newPath, file.buffer, validated.mimeType);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.assessmentQuestion.update({
          where: { id: questionId },
          data: {
            imageBucket: this.storage.bucket,
            imagePath: newPath,
            imageOriginalName: validated.safeOriginalName,
            imageMimeType: validated.mimeType,
            imageSizeBytes: validated.sizeBytes,
          },
        });
        await writeAudit(
          {
            actor,
            action: AuditAction.ASSESSMENT_QUESTION_UPDATED,
            entityType: 'AssessmentQuestion',
            entityId: questionId,
            after: { imagePath: newPath, imageSizeBytes: validated.sizeBytes },
            context: ctx,
          },
          tx,
        );
      });
    } catch (err) {
      await this.storage.deleteObject(newPath).catch(() => undefined);
      throw err;
    }

    if (q.imagePath) {
      await this.storage.deleteObject(q.imagePath).catch(() => undefined);
    }

    return {
      questionId,
      imageOriginalName: validated.safeOriginalName,
      imageMimeType: validated.mimeType,
      imageSizeBytes: validated.sizeBytes,
    };
  }

  async publishResults(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManage(actor, assessmentId);

    // Lazily finalize any expired attempts before publishing results
    await sweepExpiredAttempts(this.prisma, new Date(), assessmentId);

    // D-28f: For subjective tests, results can be published ONLY when every submitted attempt
    // (with at least 1 photo) is fully graded.
    if (existing.type === 'SUBJECTIVE') {
      const ungradedCount = await this.prisma.assessmentAttempt.count({
        where: {
          assessmentId,
          status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] },
          isGraded: false,
          subjectivePhotos: { some: { deletedAt: null } },
        },
      });
      if (ungradedCount > 0) {
        throw badRequest(
          ErrorCode.UNGRADED_ATTEMPTS_EXIST,
          `Cannot publish results: ${ungradedCount} submitted subjective attempt(s) are not fully graded yet.`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessment.update({
        where: { id: assessmentId },
        data: {
          resultsPublished: true,
          resultsPublishedAt: new Date(),
          resultsPublishedById: actor.id,
        },
        include: assessmentSummaryInclude,
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_RESULTS_PUBLISHED,
          entityType: 'Assessment',
          entityId: assessmentId,
          before: { resultsPublished: existing.resultsPublished },
          after: { resultsPublished: true },
          context: ctx,
        },
        tx,
      );

      await notifyAssessmentResultPublished(tx, updated);

      return toStaffAssessmentDto(updated);
    });
  }

  async grantReattempt(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    input: z.infer<typeof grantReattemptSchema>,
    ctx: AuditContext,
  ) {
    const assessment = await this.assertCanManage(actor, assessmentId);

    const activeEnrolment = await this.prisma.enrolment.findFirst({
      where: {
        batchId: assessment.batchId,
        studentUserId: input.studentUserId,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (!activeEnrolment) {
      throw badRequest(
        ErrorCode.INVALID_REFERENCE,
        'Student does not have an ACTIVE enrolment in this batch.',
      );
    }

    const now = new Date();
    const windowEndAt = new Date(now.getTime() + input.windowHours * 3_600_000);

    return this.prisma.$transaction(async (tx) => {
      const grant = await tx.assessmentReattemptGrant.create({
        data: {
          assessmentId,
          studentUserId: input.studentUserId,
          grantedById: actor.id,
          reason: input.reason,
          windowStartAt: now,
          windowEndAt,
        },
        include: {
          student: { select: { id: true, loginId: true, name: true } },
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_REATTEMPT_GRANTED,
          entityType: 'AssessmentReattemptGrant',
          entityId: grant.id,
          after: {
            assessmentId,
            studentUserId: input.studentUserId,
            windowStartAt: now.toISOString(),
            windowEndAt: windowEndAt.toISOString(),
          },
          reason: input.reason,
          context: ctx,
        },
        tx,
      );

      return {
        id: grant.id,
        assessmentId: grant.assessmentId,
        student: grant.student,
        reason: grant.reason,
        windowStartAt: grant.windowStartAt.toISOString(),
        windowEndAt: grant.windowEndAt.toISOString(),
      };
    });
  }

  async getResultsForStaff(actor: { id: string; role: Role }, assessmentId: string) {
    const assessment = await this.assertCanManage(actor, assessmentId);
    await sweepExpiredAttempts(this.prisma, new Date(), assessmentId);

    const [enrolments, attempts] = await Promise.all([
      this.prisma.enrolment.findMany({
        where: {
          batchId: assessment.batchId,
          status: 'ACTIVE',
          student: { status: { not: 'ARCHIVED' } },
        },
        include: {
          student: { select: { id: true, loginId: true, name: true } },
        },
        orderBy: [{ student: { name: 'asc' } }],
      }),
      this.prisma.assessmentAttempt.findMany({
        where: { assessmentId },
        include: {
          student: { select: { id: true, loginId: true, name: true } },
          subjectivePhotos: {
            where: { deletedAt: null },
            select: { id: true, isLateUpload: true },
          },
        },
        orderBy: [{ attemptNumber: 'desc' }],
      }),
    ]);

    const attemptsByStudent = new Map<string, typeof attempts>();
    for (const att of attempts) {
      const list = attemptsByStudent.get(att.studentUserId) ?? [];
      list.push(att);
      attemptsByStudent.set(att.studentUserId, list);
    }

    // Include all active students plus any student who attempted (even if later dropped)
    const studentMap = new Map<string, { id: string; loginId: string; name: string }>();
    for (const e of enrolments) studentMap.set(e.student.id, e.student);
    for (const a of attempts) studentMap.set(a.student.id, a.student);

    const rows = [...studentMap.values()].map((stu) => {
      const stuAttempts = attemptsByStudent.get(stu.id) ?? [];
      const latest = stuAttempts[0] ?? null;
      if (!latest) {
        return {
          studentUserId: stu.id,
          loginId: stu.loginId,
          name: stu.name,
          attemptId: null as string | null,
          status: 'NOT_ATTEMPTED' as const,
          attemptNumber: 0,
          totalAttempts: 0,
          totalMarks: null as number | null,
          maxMarks: null as number | null,
          correctCount: 0,
          wrongCount: 0,
          unattemptedCount: 0,
          negativeMarksDeducted: 0,
          isGraded: true,
          photoCount: 0,
          hasLateUpload: false,
          submittedAt: null as string | null,
        };
      }
      const photoCount = latest.subjectivePhotos.length;
      const hasLateUpload = latest.subjectivePhotos.some((p) => p.isLateUpload);
      const isSubjectiveNoPhotos =
        assessment.type === 'SUBJECTIVE' &&
        latest.status !== 'IN_PROGRESS' &&
        latest.unattemptedCount > 0;

      return {
        studentUserId: stu.id,
        loginId: stu.loginId,
        name: stu.name,
        attemptId: latest.id,
        status: isSubjectiveNoPhotos ? ('NOT_ATTEMPTED' as const) : latest.status,
        attemptNumber: latest.attemptNumber,
        totalAttempts: stuAttempts.length,
        totalMarks:
          latest.status === 'IN_PROGRESS'
            ? null
            : isSubjectiveNoPhotos
              ? 0
              : latest.totalMarks,
        maxMarks: latest.maxMarks,
        correctCount: latest.correctCount,
        wrongCount: latest.wrongCount,
        unattemptedCount: latest.unattemptedCount,
        negativeMarksDeducted: latest.negativeMarksDeducted,
        isGraded: latest.isGraded,
        photoCount,
        hasLateUpload,
        submittedAt: latest.submittedAt?.toISOString() ?? null,
      };
    });

    // Sort by marks descending (NOT_ATTEMPTED / IN_PROGRESS at bottom)
    rows.sort((a, b) => {
      if (a.totalMarks === null && b.totalMarks === null) return a.name.localeCompare(b.name);
      if (a.totalMarks === null) return 1;
      if (b.totalMarks === null) return -1;
      if (b.totalMarks !== a.totalMarks) return b.totalMarks - a.totalMarks;
      return a.name.localeCompare(b.name);
    });

    return {
      assessment: toStaffAssessmentDto(assessment),
      rows,
    };
  }

  async exportResultsCsv(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    ctx: AuditContext,
  ): Promise<string> {
    const { assessment, rows } = await this.getResultsForStaff(actor, assessmentId);

    await writeAudit(
      {
        actor,
        action: AuditAction.ASSESSMENT_RESULTS_EXPORTED,
        entityType: 'Assessment',
        entityId: assessmentId,
        after: { rowCount: rows.length },
        context: ctx,
      },
      this.prisma,
    );

    const headers = [
      'Assessment Title',
      'Type',
      'Batch Code',
      'Exam Track',
      'Student ID',
      'Student Name',
      'Status',
      'Attempt #',
      'Total Marks',
      'Max Marks',
      'Correct',
      'Wrong',
      'Unattempted',
      'Negative Deducted',
      'Submitted At (UTC)',
    ];

    const csvRows = rows.map((r) => [
      assessment.title,
      assessment.type,
      assessment.batch.code,
      assessment.batch.examTrack,
      r.loginId,
      r.name,
      r.status,
      r.attemptNumber,
      r.totalMarks ?? '',
      r.maxMarks ?? '',
      r.correctCount,
      r.wrongCount,
      r.unattemptedCount,
      r.negativeMarksDeducted,
      r.submittedAt ?? '',
    ]);

    return buildCsv(headers, csvRows);
  }

  // ===========================================================================
  // STUDENT ENDPOINTS (NEVER EXPOSE correctOptionIndex, isCorrect, OR OTHERS)
  // ===========================================================================

  async listForStudent(student: { id: string; role: Role }) {
    const now = new Date();
    // Lazily finalize any expired IN_PROGRESS attempts for this student
    const myExpired = await this.prisma.assessmentAttempt.findMany({
      where: {
        studentUserId: student.id,
        status: 'IN_PROGRESS',
        deadlineAt: { lte: now },
      },
      select: { id: true, deadlineAt: true },
    });
    for (const exp of myExpired) {
      await finalizeAttempt(this.prisma, exp.id, 'AUTO_SUBMITTED', exp.deadlineAt ?? now);
    }

    const assessments = await this.prisma.assessment.findMany({
      where: {
        status: { in: ['PUBLISHED', 'CLOSED'] },
        batch: {
          status: { not: 'ARCHIVED' },
          enrolments: { some: { studentUserId: student.id, status: 'ACTIVE' } },
        },
      },
      include: {
        batch: { select: { id: true, name: true, code: true, examTrack: true } },
        course: { select: { id: true, title: true } },
        _count: { select: { questions: true } },
        attempts: {
          where: { studentUserId: student.id },
          include: {
            subjectivePhotos: { where: { deletedAt: null }, select: { id: true } },
          },
          orderBy: [{ attemptNumber: 'desc' }],
        },
        reattemptGrants: {
          where: {
            studentUserId: student.id,
            consumedAt: null,
            windowStartAt: { lte: now },
            windowEndAt: { gt: now },
          },
          orderBy: [{ createdAt: 'desc' }],
          take: 1,
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    return assessments.map((a) => {
      const latest = a.attempts[0] ?? null;
      const isFinalized = latest && latest.status !== 'IN_PROGRESS';
      const isSubjectiveNoPhotos = Boolean(
        a.type === 'SUBJECTIVE' && isFinalized && latest && latest.unattemptedCount > 0,
      );
      const canSeeResult = Boolean(
        isFinalized && (a.type === 'QUIZ' || a.resultsPublished),
      );
      const resultStatus = !latest
        ? 'NOT_ATTEMPTED'
        : latest.status === 'IN_PROGRESS'
          ? 'IN_PROGRESS'
          : canSeeResult
            ? 'PUBLISHED'
            : isSubjectiveNoPhotos
              ? 'NOT_ATTEMPTED'
              : 'PENDING';

      const graceEndAt =
        a.type === 'SUBJECTIVE' && a.endAt
          ? new Date(a.endAt.getTime() + a.graceMinutes * 60_000).toISOString()
          : null;

      return {
        id: a.id,
        type: a.type,
        status: a.status,
        title: a.title,
        description: a.description,
        topic: a.topic,
        batch: a.batch,
        course: a.course,
        startAt: a.startAt?.toISOString() ?? null,
        durationMinutes: a.durationMinutes,
        endAt: a.endAt?.toISOString() ?? null,
        graceMinutes: a.graceMinutes,
        graceEndAt,
        negativeMarkingEnabled: a.negativeMarkingEnabled,
        marksPerCorrect: a.marksPerCorrect,
        negativeMarksPerWrong: a.negativeMarksPerWrong,
        questionCount: a._count.questions,
        resultsPublished: a.resultsPublished,
        hasActiveReattemptGrant: a.reattemptGrants.length > 0,
        serverNow: now.toISOString(),
        resultStatus,
        myLatestAttempt: latest
          ? {
              id: latest.id,
              attemptNumber: latest.attemptNumber,
              status: isSubjectiveNoPhotos ? 'NOT_ATTEMPTED' : latest.status,
              startedAt: latest.startedAt.toISOString(),
              deadlineAt: latest.deadlineAt?.toISOString() ?? null,
              submittedAt: latest.submittedAt?.toISOString() ?? null,
            }
          : null,
        myResult:
          canSeeResult && latest
            ? {
                totalMarks: isSubjectiveNoPhotos ? 0 : latest.totalMarks,
                maxMarks: latest.maxMarks,
                correctCount: latest.correctCount,
                wrongCount: latest.wrongCount,
                unattemptedCount: latest.unattemptedCount,
                negativeMarksDeducted: latest.negativeMarksDeducted,
                ...(a.type === 'SUBJECTIVE' ? { isNotAttempted: isSubjectiveNoPhotos } : {}),
              }
            : null,
      };
    });
  }

  private async buildStudentAttemptPayload(
    attemptId: string,
    includeQuestions: boolean,
    now: Date,
  ) {
    const attempt = await this.prisma.assessmentAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      include: {
        assessment: {
          include: {
            batch: { select: { id: true, name: true, code: true, examTrack: true } },
            course: { select: { id: true, title: true } },
            questions: {
              orderBy: [{ orderIndex: 'asc' }],
              // SECURITY: deliberately select ONLY non-secret fields for students (never correctOptionIndex!)
              select: {
                id: true,
                orderIndex: true,
                prompt: true,
                options: true,
                marks: true,
                imagePath: true,
                imageOriginalName: true,
              },
            },
          },
        },
        answers: {
          select: { questionId: true, selectedOptionIndex: true, savedAt: true },
        },
        subjectivePhotos: {
          where: { deletedAt: null },
          orderBy: [{ uploadedAt: 'asc' }],
          select: {
            id: true,
            questionId: true,
            storagePath: true,
            originalName: true,
            mimeType: true,
            sizeBytes: true,
            isLateUpload: true,
            uploadedAt: true,
          },
        },
        subjectiveGrades: {
          select: {
            questionId: true,
            marksAwarded: true,
            comment: true,
          },
        },
      },
    });

    const a = attempt.assessment;
    const isFinalized = attempt.status !== 'IN_PROGRESS';
    const isSubjectiveNoPhotos = Boolean(
      a.type === 'SUBJECTIVE' && isFinalized && attempt.unattemptedCount > 0,
    );
    const canSeeResult = Boolean(isFinalized && (a.type === 'QUIZ' || a.resultsPublished));

    let questions: Array<{
      id: string;
      orderIndex: number;
      prompt: string;
      options: string[];
      marks: number;
      imageUrl: string | null;
    }> = [];

    if (includeQuestions && attempt.status === 'IN_PROGRESS') {
      questions = await Promise.all(
        a.questions.map(async (q) => {
          let imageUrl: string | null = null;
          if (q.imagePath) {
            const signed = await this.storage.createSignedDownloadUrl(
              q.imagePath,
              SIGNED_URL_EXPIRES_IN_SECONDS,
            );
            imageUrl = signed.signedUrl;
          }
          return {
            id: q.id,
            orderIndex: q.orderIndex,
            prompt: q.prompt,
            options: q.options as string[],
            marks: q.marks ?? a.marksPerCorrect,
            imageUrl,
          };
        }),
      );
    }

    const savedAnswers: Record<string, number | null> = {};
    for (const ans of attempt.answers) {
      savedAnswers[ans.questionId] = ans.selectedOptionIndex;
    }

    // Student's own uploaded photos (for SUBJECTIVE attempts)
    const photos =
      a.type === 'SUBJECTIVE'
        ? await Promise.all(
            attempt.subjectivePhotos.map(async (p) => {
              const signed = await this.storage.createSignedDownloadUrl(
                p.storagePath,
                SIGNED_URL_EXPIRES_IN_SECONDS,
              );
              return {
                id: p.id,
                questionId: p.questionId,
                originalName: p.originalName,
                mimeType: p.mimeType,
                sizeBytes: p.sizeBytes,
                isLateUpload: p.isLateUpload,
                uploadedAt: p.uploadedAt.toISOString(),
                url: signed.signedUrl,
              };
            }),
          )
        : [];

    const gradeByQ = new Map(attempt.subjectiveGrades.map((g) => [g.questionId, g]));
    const questionGrades =
      a.type === 'SUBJECTIVE' && canSeeResult
        ? a.questions.map((q) => {
            const g = gradeByQ.get(q.id);
            return {
              questionId: q.id,
              orderIndex: q.orderIndex,
              prompt: q.prompt,
              maxMarks: q.marks ?? a.marksPerCorrect,
              marksAwarded: isSubjectiveNoPhotos ? 0 : (g?.marksAwarded ?? 0),
              comment: g?.comment ?? null,
            };
          })
        : null;

    const graceEndAt =
      a.type === 'SUBJECTIVE' && a.endAt
        ? new Date(a.endAt.getTime() + a.graceMinutes * 60_000).toISOString()
        : null;

    return {
      serverNow: now.toISOString(),
      attempt: {
        id: attempt.id,
        assessmentId: attempt.assessmentId,
        attemptNumber: attempt.attemptNumber,
        status: isSubjectiveNoPhotos ? 'NOT_ATTEMPTED' : attempt.status,
        startedAt: attempt.startedAt.toISOString(),
        deadlineAt: attempt.deadlineAt?.toISOString() ?? null,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
      },
      assessment: {
        id: a.id,
        type: a.type,
        title: a.title,
        description: a.description,
        topic: a.topic,
        batch: a.batch,
        course: a.course,
        startAt: a.startAt?.toISOString() ?? null,
        endAt: a.endAt?.toISOString() ?? null,
        durationMinutes: a.durationMinutes,
        graceMinutes: a.graceMinutes,
        graceEndAt,
        negativeMarkingEnabled: a.negativeMarkingEnabled,
        marksPerCorrect: a.marksPerCorrect,
        negativeMarksPerWrong: a.negativeMarksPerWrong,
      },
      questions,
      savedAnswers,
      photos,
      resultStatus: !isFinalized
        ? 'IN_PROGRESS'
        : canSeeResult
          ? 'PUBLISHED'
          : isSubjectiveNoPhotos
            ? 'NOT_ATTEMPTED'
            : 'PENDING',
      result: canSeeResult
        ? {
            totalMarks: isSubjectiveNoPhotos ? 0 : attempt.totalMarks,
            maxMarks: attempt.maxMarks,
            correctCount: attempt.correctCount,
            wrongCount: attempt.wrongCount,
            unattemptedCount: attempt.unattemptedCount,
            negativeMarksDeducted: attempt.negativeMarksDeducted,
            ...(a.type === 'SUBJECTIVE' ? { isNotAttempted: isSubjectiveNoPhotos } : {}),
            ...(questionGrades ? { questionGrades } : {}),
          }
        : null,
    };
  }

  async startOrResumeAttempt(student: { id: string; role: Role }, assessmentId: string) {
    const assessment = await this.prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: { _count: { select: { questions: true } } },
    });
    if (!assessment) throw notFound('Assessment not found.');

    await Policy.assertStudentEnrolledInBatch(this.prisma, student, assessment.batchId);

    if (assessment.status !== 'PUBLISHED') {
      throw badRequest(
        ErrorCode.ASSESSMENT_NOT_OPEN,
        'This assessment is not currently open.',
      );
    }

    const now = new Date();
    const existingAttempts = await this.prisma.assessmentAttempt.findMany({
      where: { assessmentId, studentUserId: student.id },
      orderBy: [{ attemptNumber: 'desc' }],
    });

    const latest = existingAttempts[0] ?? null;

    // 1. If latest attempt is IN_PROGRESS: either resume it or lazily auto-submit if expired
    if (latest && latest.status === 'IN_PROGRESS') {
      if (latest.deadlineAt && now >= latest.deadlineAt) {
        await finalizeAttempt(this.prisma, latest.id, 'AUTO_SUBMITTED', latest.deadlineAt);
      } else {
        // Resume the SAME attempt (connection drop recovery; NOT a new attempt)
        return this.buildStudentAttemptPayload(latest.id, true, now);
      }
    }

    // Re-read after possible lazy auto-submit
    const refreshedAttempts = await this.prisma.assessmentAttempt.findMany({
      where: { assessmentId, studentUserId: student.id },
      orderBy: [{ attemptNumber: 'desc' }],
    });

    // 2. If student already has a submitted attempt, require an active unconsumed re-attempt grant
    if (refreshedAttempts.length > 0) {
      const grant = await this.prisma.assessmentReattemptGrant.findFirst({
        where: {
          assessmentId,
          studentUserId: student.id,
          consumedAt: null,
          windowStartAt: { lte: now },
          windowEndAt: { gt: now },
        },
        orderBy: [{ createdAt: 'desc' }],
      });
      if (!grant) {
        throw conflict(
          ErrorCode.ATTEMPT_ALREADY_EXISTS,
          'You have already attempted this assessment. Ask your teacher for a re-attempt grant if needed.',
        );
      }

      const nextNum = refreshedAttempts[0]!.attemptNumber + 1;
      const totalMins =
        (assessment.durationMinutes ?? 0) +
        (assessment.type === 'SUBJECTIVE' ? assessment.graceMinutes : 0);
      const durationDeadline =
        totalMins > 0 ? new Date(now.getTime() + totalMins * 60_000) : grant.windowEndAt;
      const deadlineAt =
        durationDeadline < grant.windowEndAt ? durationDeadline : grant.windowEndAt;

      const created = await this.prisma.$transaction(async (tx) => {
        await tx.assessmentReattemptGrant.update({
          where: { id: grant.id },
          data: { consumedAt: now },
        });
        return tx.assessmentAttempt.create({
          data: {
            assessmentId,
            studentUserId: student.id,
            attemptNumber: nextNum,
            reattemptGrantId: grant.id,
            status: 'IN_PROGRESS',
            startedAt: now,
            deadlineAt,
          },
        });
      });

      return this.buildStudentAttemptPayload(created.id, true, now);
    }

    // 3. First attempt: enforce server-time window rules
    let deadlineAt: Date | null = null;
    if (assessment.type === 'TEST') {
      if (!assessment.startAt || !assessment.endAt) {
        throw badRequest(ErrorCode.ASSESSMENT_NOT_OPEN, 'Test schedule is not configured.');
      }
      if (now < assessment.startAt) {
        throw badRequest(
          ErrorCode.ASSESSMENT_NOT_OPEN,
          'This test has not started yet (server time).',
        );
      }
      if (now >= assessment.endAt) {
        throw badRequest(
          ErrorCode.ATTEMPT_DEADLINE_PASSED,
          'The test window has already ended.',
        );
      }
      // Same end time for everyone; late start gets less time
      deadlineAt = assessment.endAt;
    } else if (assessment.type === 'SUBJECTIVE') {
      if (!assessment.startAt || !assessment.endAt) {
        throw badRequest(ErrorCode.ASSESSMENT_NOT_OPEN, 'Subjective test schedule is not configured.');
      }
      const graceEndAt = new Date(assessment.endAt.getTime() + assessment.graceMinutes * 60_000);
      if (now < assessment.startAt) {
        throw badRequest(
          ErrorCode.ASSESSMENT_NOT_OPEN,
          'This subjective test has not started yet (server time).',
        );
      }
      if (now >= graceEndAt) {
        throw badRequest(
          ErrorCode.ATTEMPT_DEADLINE_PASSED,
          'The subjective test window and 15-minute upload grace period have ended.',
        );
      }
      deadlineAt = graceEndAt;
    } else if (assessment.durationMinutes) {
      deadlineAt = new Date(now.getTime() + assessment.durationMinutes * 60_000);
    }

    const created = await this.prisma.assessmentAttempt.create({
      data: {
        assessmentId,
        studentUserId: student.id,
        attemptNumber: 1,
        status: 'IN_PROGRESS',
        startedAt: now,
        deadlineAt,
      },
    });

    return this.buildStudentAttemptPayload(created.id, true, now);
  }

  async getAttemptForStudent(student: { id: string; role: Role }, attemptId: string) {
    const attempt = await this.prisma.assessmentAttempt.findUnique({
      where: { id: attemptId },
    });
    if (!attempt) throw notFound('Attempt not found.');
    if (attempt.studentUserId !== student.id) {
      throw forbidden('You cannot view another student’s attempt.');
    }

    const now = new Date();
    if (attempt.status === 'IN_PROGRESS' && attempt.deadlineAt && now >= attempt.deadlineAt) {
      await finalizeAttempt(this.prisma, attempt.id, 'AUTO_SUBMITTED', attempt.deadlineAt);
    }

    return this.buildStudentAttemptPayload(attemptId, true, now);
  }

  async saveAnswers(
    student: { id: string; role: Role },
    attemptId: string,
    input: z.infer<typeof saveAnswersSchema>,
  ) {
    const attempt = await this.prisma.assessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        assessment: {
          include: {
            questions: { select: { id: true, options: true } },
          },
        },
      },
    });
    if (!attempt) throw notFound('Attempt not found.');
    if (attempt.studentUserId !== student.id) {
      throw forbidden('You cannot modify another student’s attempt.');
    }
    if (attempt.status !== 'IN_PROGRESS') {
      throw badRequest(
        ErrorCode.ATTEMPT_ALREADY_SUBMITTED,
        'This attempt has already been submitted.',
      );
    }

    const now = new Date();
    if (attempt.deadlineAt && now >= attempt.deadlineAt) {
      await finalizeAttempt(this.prisma, attempt.id, 'AUTO_SUBMITTED', attempt.deadlineAt);
      throw badRequest(
        ErrorCode.ATTEMPT_DEADLINE_PASSED,
        'Time is up. Your attempt has been auto-submitted.',
      );
    }

    const qMap = new Map(
      attempt.assessment.questions.map((q) => [q.id, (q.options as string[]).length]),
    );
    for (const ans of input.answers) {
      const optCount = qMap.get(ans.questionId);
      if (optCount === undefined) {
        throw badRequest(ErrorCode.INVALID_REFERENCE, 'Question does not belong to this assessment.');
      }
      if (ans.selectedOptionIndex !== null && ans.selectedOptionIndex >= optCount) {
        throw badRequest(ErrorCode.VALIDATION_ERROR, 'Selected option index is out of range.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      for (const ans of input.answers) {
        await tx.assessmentAnswer.upsert({
          where: { attemptId_questionId: { attemptId, questionId: ans.questionId } },
          create: {
            attemptId,
            questionId: ans.questionId,
            selectedOptionIndex: ans.selectedOptionIndex,
            savedAt: now,
          },
          update: {
            selectedOptionIndex: ans.selectedOptionIndex,
            savedAt: now,
          },
        });
      }
    });

    return { savedCount: input.answers.length, savedAt: now.toISOString() };
  }

  async submitAttempt(student: { id: string; role: Role }, attemptId: string) {
    const attempt = await this.prisma.assessmentAttempt.findUnique({
      where: { id: attemptId },
    });
    if (!attempt) throw notFound('Attempt not found.');
    if (attempt.studentUserId !== student.id) {
      throw forbidden('You cannot submit another student’s attempt.');
    }
    if (attempt.status !== 'IN_PROGRESS') {
      throw badRequest(
        ErrorCode.ATTEMPT_ALREADY_SUBMITTED,
        'This attempt has already been submitted.',
      );
    }

    const now = new Date();
    if (attempt.deadlineAt && now > attempt.deadlineAt) {
      await finalizeAttempt(this.prisma, attempt.id, 'AUTO_SUBMITTED', attempt.deadlineAt);
      throw badRequest(
        ErrorCode.ATTEMPT_DEADLINE_PASSED,
        'Submission refused: the deadline has passed. Saved answers were auto-submitted.',
      );
    }

    await finalizeAttempt(this.prisma, attempt.id, 'SUBMITTED', now);
    return this.buildStudentAttemptPayload(attemptId, false, now);
  }
}

function idParam(raw: unknown, label = 'Resource'): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound(`${label} not found.`);
  return parsed.data;
}

export function assessmentRoutes(deps: AppDeps): RouteDef[] {
  const storage: StorageProvider = deps.storage ?? createStorageFromEnv(deps.env);
  const svc = new AssessmentsService(deps.prisma, storage);

  const staffRoutes = (prefix: '/admin' | '/teacher', accessPolicy: typeof ADMIN_ONLY): RouteDef[] => [
    {
      method: 'post',
      path: `${prefix}/assessments`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = createAssessmentSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.create(actor, body, auditContext(req));
        sendOk(res, created, { status: 201, message: 'Assessment created.' });
      },
    },
    {
      method: 'get',
      path: `${prefix}/assessments`,
      access: accessPolicy,
      handler: async (req, res) => {
        const q = listAssessmentsQuery.parse(req.query);
        const { user } = authOf(req);
        const items = await svc.listForStaff(user, q);
        sendOk(res, items);
      },
    },
    {
      method: 'get',
      path: `${prefix}/assessments/:id`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const detail = await svc.getForStaff(user, idParam(req.params.id, 'Assessment'));
        sendOk(res, detail);
      },
    },
    {
      method: 'patch',
      path: `${prefix}/assessments/:id`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = updateAssessmentSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.update(actor, idParam(req.params.id, 'Assessment'), body, auditContext(req));
        sendOk(res, updated, { message: 'Assessment updated.' });
      },
    },
    {
      method: 'post',
      path: `${prefix}/assessments/:id/publish`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.publish(actor, idParam(req.params.id, 'Assessment'), auditContext(req));
        sendOk(res, updated, { message: 'Assessment published.' });
      },
    },
    {
      method: 'post',
      path: `${prefix}/assessments/:id/close`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.close(actor, idParam(req.params.id, 'Assessment'), auditContext(req));
        sendOk(res, updated, { message: 'Assessment closed.' });
      },
    },
    {
      method: 'post',
      path: `${prefix}/assessments/:id/questions`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = questionBodySchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.addQuestion(actor, idParam(req.params.id, 'Assessment'), body, auditContext(req));
        sendOk(res, created, { status: 201, message: 'Question added.' });
      },
    },
    {
      method: 'patch',
      path: `${prefix}/assessments/:id/questions/:questionId`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = updateQuestionSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.updateQuestion(
          actor,
          idParam(req.params.id, 'Assessment'),
          idParam(req.params.questionId, 'Question'),
          body,
          auditContext(req),
        );
        sendOk(res, updated, { message: 'Question updated.' });
      },
    },
    {
      method: 'delete',
      path: `${prefix}/assessments/:id/questions/:questionId`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        await svc.deleteQuestion(
          actor,
          idParam(req.params.id, 'Assessment'),
          idParam(req.params.questionId, 'Question'),
          auditContext(req),
        );
        sendOk(res, null, { message: 'Question deleted.' });
      },
    },
    {
      method: 'post',
      path: `${prefix}/assessments/:id/questions/:questionId/image`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { file } = await parseMultipartRequest(req);
        if (!file) throw badRequest(ErrorCode.VALIDATION_ERROR, 'Attach a JPG or PNG image in the "file" field.');
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const data = await svc.uploadQuestionImage(
          actor,
          idParam(req.params.id, 'Assessment'),
          idParam(req.params.questionId, 'Question'),
          file,
          auditContext(req),
        );
        sendOk(res, data, { message: 'Question image uploaded.' });
      },
    },
    {
      method: 'post',
      path: `${prefix}/assessments/:id/publish-results`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.publishResults(actor, idParam(req.params.id, 'Assessment'), auditContext(req));
        sendOk(res, updated, { message: 'Results published.' });
      },
    },
    {
      method: 'post',
      path: `${prefix}/assessments/:id/reattempt-grants`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = grantReattemptSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const grant = await svc.grantReattempt(actor, idParam(req.params.id, 'Assessment'), body, auditContext(req));
        sendOk(res, grant, { status: 201, message: 'Re-attempt granted.' });
      },
    },
    {
      method: 'get',
      path: `${prefix}/assessments/:id/results`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const results = await svc.getResultsForStaff(user, idParam(req.params.id, 'Assessment'));
        sendOk(res, results);
      },
    },
    {
      method: 'get',
      path: `${prefix}/assessments/:id/results.csv`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const csv = await svc.exportResultsCsv(actor, idParam(req.params.id, 'Assessment'), auditContext(req));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="assessment-results.csv"');
        res.status(200).send(csv);
      },
    },
  ];

  return [
    ...staffRoutes('/admin', ADMIN_ONLY),
    ...staffRoutes('/teacher', TEACHER_ONLY),

    // Student assessment & attempt routes
    {
      method: 'get',
      path: '/student/assessments',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const items = await svc.listForStudent(user);
        sendOk(res, items);
      },
    },
    {
      method: 'post',
      path: '/student/assessments/:id/start',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const payload = await svc.startOrResumeAttempt(user, idParam(req.params.id, 'Assessment'));
        sendOk(res, payload, { message: 'Attempt active.' });
      },
    },
    {
      method: 'get',
      path: '/student/attempts/:attemptId',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const payload = await svc.getAttemptForStudent(user, idParam(req.params.attemptId, 'Attempt'));
        sendOk(res, payload);
      },
    },
    {
      method: 'put',
      path: '/student/attempts/:attemptId/answers',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const body = saveAnswersSchema.parse(req.body);
        const { user } = authOf(req);
        const saved = await svc.saveAnswers(user, idParam(req.params.attemptId, 'Attempt'), body);
        sendOk(res, saved, { message: 'Answers saved.' });
      },
    },
    {
      method: 'post',
      path: '/student/attempts/:attemptId/submit',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const payload = await svc.submitAttempt(user, idParam(req.params.attemptId, 'Attempt'));
        sendOk(res, payload, { message: 'Assessment submitted.' });
      },
    },
  ];
}
