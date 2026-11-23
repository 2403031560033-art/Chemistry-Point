import { randomUUID } from 'node:crypto';
import type { PrismaClient, Role } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, forbidden, notFound } from '../../lib/errors.js';
import {
  SIGNED_URL_EXPIRES_IN_SECONDS,
  validateQuestionImageBuffer,
} from '../../lib/file-validation.js';
import { sendOk } from '../../lib/http.js';
import { parseMultipartRequest } from '../../lib/multipart.js';
import { createStorageFromEnv, type StorageProvider } from '../../lib/supabase-storage.js';
import { Policy } from '../../policy/index.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { uuidParam } from '../users/users.schemas.js';
import { finalizeAttempt, sweepExpiredAttempts } from './assessments.grading.js';

const ADMIN_ONLY = access(['ADMIN']);
const TEACHER_ONLY = access(['TEACHER']);
const STUDENT_ONLY = access(['STUDENT']);
const ANY_AUTH = access(['ADMIN', 'TEACHER', 'STUDENT']);

const MAX_PHOTOS_PER_QUESTION = 4;

const optionalLongText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const createSubjectiveQuestionSchema = z
  .object({
    prompt: z.string().trim().min(1, 'Question prompt is required.').max(4000),
    maxMarks: z.coerce.number().int().min(1, 'Max marks must be at least 1.').max(100),
    modelAnswer: optionalLongText(5000),
    markingChecklist: optionalLongText(3000),
  })
  .strict();

const updateSubjectiveQuestionSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000).optional(),
    maxMarks: z.coerce.number().int().min(1).max(100).optional(),
    modelAnswer: optionalLongText(5000),
    markingChecklist: optionalLongText(3000),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const saveGradeSchema = z
  .object({
    marksAwarded: z.coerce.number().int().min(0, 'Marks cannot be negative.'),
    comment: optionalLongText(2000),
  })
  .strict();

function idParam(raw: unknown, label = 'Resource'): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound(`${label} not found.`);
  return parsed.data;
}

export class SubjectiveService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageProvider,
  ) {}

  private async assertCanManageSubjective(
    actor: { id: string; role: Role },
    assessmentId: string,
  ) {
    const assessment = await this.prisma.assessment.findUnique({
      where: { id: assessmentId },
      include: {
        batch: { select: { id: true, name: true, code: true, examTrack: true } },
        _count: { select: { questions: true, attempts: true } },
      },
    });
    if (!assessment) throw notFound('Assessment not found.');
    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, assessment.batchId);
    }
    if (assessment.type !== 'SUBJECTIVE') {
      throw badRequest(
        ErrorCode.VALIDATION_ERROR,
        'This endpoint applies only to SUBJECTIVE assessments.',
      );
    }
    return assessment;
  }

  async addQuestion(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    input: z.infer<typeof createSubjectiveQuestionSchema>,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManageSubjective(actor, assessmentId);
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
          options: [],
          correctOptionIndex: 0,
          marks: input.maxMarks,
          modelAnswer: input.modelAnswer ?? null,
          markingChecklist: input.markingChecklist ?? null,
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_QUESTION_ADDED,
          entityType: 'AssessmentQuestion',
          entityId: created.id,
          after: { assessmentId, orderIndex: created.orderIndex, maxMarks: created.marks },
          context: ctx,
        },
        tx,
      );

      return {
        id: created.id,
        orderIndex: created.orderIndex,
        prompt: created.prompt,
        marks: created.marks,
        maxMarks: created.marks,
        modelAnswer: created.modelAnswer,
        markingChecklist: created.markingChecklist,
        hasImage: false,
      };
    });
  }

  async updateQuestion(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    questionId: string,
    input: z.infer<typeof updateSubjectiveQuestionSchema>,
    ctx: AuditContext,
  ) {
    const existing = await this.assertCanManageSubjective(actor, assessmentId);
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

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessmentQuestion.update({
        where: { id: questionId },
        data: {
          ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
          ...(input.maxMarks !== undefined ? { marks: input.maxMarks } : {}),
          ...(input.modelAnswer !== undefined ? { modelAnswer: input.modelAnswer } : {}),
          ...(input.markingChecklist !== undefined
            ? { markingChecklist: input.markingChecklist }
            : {}),
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ASSESSMENT_QUESTION_UPDATED,
          entityType: 'AssessmentQuestion',
          entityId: questionId,
          after: { assessmentId, maxMarks: updated.marks },
          context: ctx,
        },
        tx,
      );

      return {
        id: updated.id,
        orderIndex: updated.orderIndex,
        prompt: updated.prompt,
        marks: updated.marks,
        maxMarks: updated.marks,
        modelAnswer: updated.modelAnswer,
        markingChecklist: updated.markingChecklist,
        hasImage: Boolean(updated.imagePath),
      };
    });
  }

  async uploadAnswerPhoto(
    student: { id: string; role: Role },
    attemptId: string,
    questionId: string,
    file: { filename: string; buffer: Buffer },
  ) {
    const attempt = await this.prisma.assessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        assessment: {
          select: {
            id: true,
            type: true,
            endAt: true,
            durationMinutes: true,
            graceMinutes: true,
          },
        },
      },
    });
    if (!attempt) throw notFound('Attempt not found.');
    if (attempt.studentUserId !== student.id) {
      throw forbidden('You cannot upload answer photos to another student’s attempt.');
    }
    if (attempt.assessment.type !== 'SUBJECTIVE') {
      throw badRequest(
        ErrorCode.VALIDATION_ERROR,
        'Photo uploads are allowed only for subjective tests.',
      );
    }
    if (attempt.status !== 'IN_PROGRESS') {
      throw badRequest(
        ErrorCode.ATTEMPT_ALREADY_SUBMITTED,
        'This attempt has already closed.',
      );
    }

    const now = new Date();
    if (attempt.deadlineAt && now >= attempt.deadlineAt) {
      await finalizeAttempt(this.prisma, attempt.id, 'AUTO_SUBMITTED', attempt.deadlineAt);
      throw badRequest(
        ErrorCode.ATTEMPT_DEADLINE_PASSED,
        'Upload refused: the 15-minute upload grace period has ended.',
      );
    }

    const question = await this.prisma.assessmentQuestion.findFirst({
      where: { id: questionId, assessmentId: attempt.assessmentId },
      select: { id: true },
    });
    if (!question) {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Question does not belong to this assessment.');
    }

    // Enforce max 4 active photos per question
    const existingCount = await this.prisma.subjectiveAnswerPhoto.count({
      where: { attemptId, questionId, deletedAt: null },
    });
    if (existingCount >= MAX_PHOTOS_PER_QUESTION) {
      throw badRequest(
        ErrorCode.PHOTO_LIMIT_EXCEEDED,
        `You can upload at most ${MAX_PHOTOS_PER_QUESTION} photos per question. Delete an existing photo to replace it.`,
      );
    }

    // Magic-byte + 5 MB validation (JPG or PNG only)
    const validated = validateQuestionImageBuffer(file.buffer, file.filename);

    // Flag photos uploaded after test endAt within the 15-minute grace period
    const writeEndAt =
      attempt.reattemptGrantId && attempt.assessment.durationMinutes
        ? new Date(attempt.startedAt.getTime() + attempt.assessment.durationMinutes * 60_000)
        : attempt.assessment.endAt;
    const isLateUpload = Boolean(writeEndAt && now > writeEndAt);

    const storagePath = `answer-sheets/${attempt.assessmentId}/${attempt.id}/${questionId}/${randomUUID()}.${validated.ext}`;
    await this.storage.uploadObject(storagePath, file.buffer, validated.mimeType);

    try {
      const created = await this.prisma.subjectiveAnswerPhoto.create({
        data: {
          attemptId,
          questionId,
          bucket: this.storage.bucket,
          storagePath,
          originalName: validated.safeOriginalName,
          mimeType: validated.mimeType,
          sizeBytes: validated.sizeBytes,
          isLateUpload,
          uploadedAt: now,
        },
      });

      const signed = await this.storage.createSignedDownloadUrl(
        created.storagePath,
        SIGNED_URL_EXPIRES_IN_SECONDS,
      );

      return {
        id: created.id,
        questionId: created.questionId,
        originalName: created.originalName,
        mimeType: created.mimeType,
        sizeBytes: created.sizeBytes,
        isLateUpload: created.isLateUpload,
        uploadedAt: created.uploadedAt.toISOString(),
        url: signed.signedUrl,
      };
    } catch (err) {
      await this.storage.deleteObject(storagePath).catch(() => undefined);
      throw err;
    }
  }

  async deleteAnswerPhoto(
    student: { id: string; role: Role },
    attemptId: string,
    photoId: string,
  ) {
    const photo = await this.prisma.subjectiveAnswerPhoto.findFirst({
      where: { id: photoId, attemptId, deletedAt: null },
      include: { attempt: true },
    });
    if (!photo) throw notFound('Answer photo not found.');
    if (photo.attempt.studentUserId !== student.id) {
      throw forbidden('You cannot delete another student’s answer photo.');
    }
    if (photo.attempt.status !== 'IN_PROGRESS') {
      throw badRequest(
        ErrorCode.ATTEMPT_ALREADY_SUBMITTED,
        'Photos cannot be deleted after the attempt has closed.',
      );
    }

    const now = new Date();
    if (photo.attempt.deadlineAt && now >= photo.attempt.deadlineAt) {
      await finalizeAttempt(
        this.prisma,
        photo.attempt.id,
        'AUTO_SUBMITTED',
        photo.attempt.deadlineAt,
      );
      throw badRequest(
        ErrorCode.ATTEMPT_DEADLINE_PASSED,
        'The upload grace period has ended; photos can no longer be changed.',
      );
    }

    await this.prisma.subjectiveAnswerPhoto.update({
      where: { id: photoId },
      data: { deletedAt: now },
    });
    await this.storage.deleteObject(photo.storagePath).catch(() => undefined);
  }

  async getPhotoAccess(user: { id: string; role: Role }, photoId: string) {
    const photo = await this.prisma.subjectiveAnswerPhoto.findUnique({
      where: { id: photoId },
      include: {
        attempt: {
          include: {
            assessment: { select: { id: true, batchId: true } },
          },
        },
      },
    });
    if (!photo || photo.deletedAt) {
      throw notFound('Answer photo not found or has been cleaned up.');
    }

    if (user.role === 'STUDENT') {
      if (photo.attempt.studentUserId !== user.id) {
        throw forbidden('You cannot access another student’s answer photos.');
      }
    } else if (user.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(
        this.prisma,
        user,
        photo.attempt.assessment.batchId,
      );
    }

    const signed = await this.storage.createSignedDownloadUrl(
      photo.storagePath,
      SIGNED_URL_EXPIRES_IN_SECONDS,
    );

    return {
      photoId: photo.id,
      originalName: photo.originalName,
      mimeType: photo.mimeType,
      sizeBytes: photo.sizeBytes,
      isLateUpload: photo.isLateUpload,
      url: signed.signedUrl,
      expiresInSeconds: SIGNED_URL_EXPIRES_IN_SECONDS,
    };
  }

  async getGradingSheet(
    actor: { id: string; role: Role },
    assessmentId: string,
    attemptId: string,
  ) {
    const assessment = await this.assertCanManageSubjective(actor, assessmentId);
    await sweepExpiredAttempts(this.prisma, new Date(), assessmentId);

    const attempt = await this.prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, assessmentId },
      include: {
        student: { select: { id: true, loginId: true, name: true } },
        subjectivePhotos: {
          where: { deletedAt: null },
          orderBy: [{ uploadedAt: 'asc' }],
        },
        subjectiveGrades: {
          include: {
            gradedBy: { select: { id: true, loginId: true, name: true } },
          },
        },
      },
    });
    if (!attempt) throw notFound('Attempt not found.');

    const questions = await this.prisma.assessmentQuestion.findMany({
      where: { assessmentId },
      orderBy: [{ orderIndex: 'asc' }],
    });

    const photosByQ = new Map<string, typeof attempt.subjectivePhotos>();
    for (const p of attempt.subjectivePhotos) {
      const list = photosByQ.get(p.questionId) ?? [];
      list.push(p);
      photosByQ.set(p.questionId, list);
    }
    const gradeByQ = new Map(attempt.subjectiveGrades.map((g) => [g.questionId, g]));

    const items = await Promise.all(
      questions.map(async (q) => {
        let questionImageUrl: string | null = null;
        if (q.imagePath) {
          const signed = await this.storage.createSignedDownloadUrl(
            q.imagePath,
            SIGNED_URL_EXPIRES_IN_SECONDS,
          );
          questionImageUrl = signed.signedUrl;
        }

        const qPhotos = await Promise.all(
          (photosByQ.get(q.id) ?? []).map(async (p) => {
            const signed = await this.storage.createSignedDownloadUrl(
              p.storagePath,
              SIGNED_URL_EXPIRES_IN_SECONDS,
            );
            return {
              id: p.id,
              originalName: p.originalName,
              mimeType: p.mimeType,
              sizeBytes: p.sizeBytes,
              isLateUpload: p.isLateUpload,
              uploadedAt: p.uploadedAt.toISOString(),
              url: signed.signedUrl,
            };
          }),
        );

        const g = gradeByQ.get(q.id) ?? null;

        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          prompt: q.prompt,
          maxMarks: q.marks ?? assessment.marksPerCorrect,
          modelAnswer: q.modelAnswer,
          markingChecklist: q.markingChecklist,
          questionImageUrl,
          photos: qPhotos,
          grade: g
            ? {
                marksAwarded: g.marksAwarded,
                comment: g.comment,
                gradedBy: g.gradedBy,
                gradedAt: g.gradedAt.toISOString(),
              }
            : null,
        };
      }),
    );

    return {
      assessment: {
        id: assessment.id,
        title: assessment.title,
        resultsPublished: assessment.resultsPublished,
        batch: assessment.batch,
      },
      attempt: {
        id: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status:
          attempt.status !== 'IN_PROGRESS' && attempt.unattemptedCount > 0
            ? 'NOT_ATTEMPTED'
            : attempt.status,
        isGraded: attempt.isGraded,
        totalMarks: attempt.totalMarks,
        maxMarks: attempt.maxMarks,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        student: attempt.student,
      },
      questions: items,
    };
  }

  async saveQuestionGrade(
    actor: AuditActor & { id: string; role: Role },
    assessmentId: string,
    attemptId: string,
    questionId: string,
    input: z.infer<typeof saveGradeSchema>,
    ctx: AuditContext,
  ) {
    const assessment = await this.assertCanManageSubjective(actor, assessmentId);
    await sweepExpiredAttempts(this.prisma, new Date(), assessmentId);

    const attempt = await this.prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, assessmentId },
    });
    if (!attempt) throw notFound('Attempt not found.');
    if (attempt.status === 'IN_PROGRESS') {
      throw badRequest(
        ErrorCode.VALIDATION_ERROR,
        'Cannot grade an attempt that is still in progress.',
      );
    }

    const questions = await this.prisma.assessmentQuestion.findMany({
      where: { assessmentId },
      select: { id: true, marks: true },
    });
    const question = questions.find((q) => q.id === questionId);
    if (!question) throw notFound('Question not found.');

    const questionMaxMarks = question.marks ?? assessment.marksPerCorrect;
    if (input.marksAwarded > questionMaxMarks) {
      throw badRequest(
        ErrorCode.VALIDATION_ERROR,
        `Marks awarded (${input.marksAwarded}) cannot exceed question max marks (${questionMaxMarks}).`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.subjectiveGrade.findUnique({
        where: { attemptId_questionId: { attemptId, questionId } },
      });

      const saved = await tx.subjectiveGrade.upsert({
        where: { attemptId_questionId: { attemptId, questionId } },
        create: {
          attemptId,
          questionId,
          marksAwarded: input.marksAwarded,
          comment: input.comment ?? null,
          gradedById: actor.id,
          gradedAt: new Date(),
        },
        update: {
          marksAwarded: input.marksAwarded,
          comment: input.comment ?? null,
          gradedById: actor.id,
          gradedAt: new Date(),
        },
      });

      const allGrades = await tx.subjectiveGrade.findMany({
        where: { attemptId },
        select: { questionId: true, marksAwarded: true },
      });

      const totalMarks = allGrades.reduce((sum, g) => sum + g.marksAwarded, 0);
      const maxMarks = questions.reduce((sum, q) => sum + (q.marks ?? assessment.marksPerCorrect), 0);
      const isGraded = allGrades.length >= questions.length;

      await tx.assessmentAttempt.update({
        where: { id: attemptId },
        data: { totalMarks, maxMarks, isGraded },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.SUBJECTIVE_GRADE_SAVED,
          entityType: 'SubjectiveGrade',
          entityId: saved.id,
          before: existing
            ? { marksAwarded: existing.marksAwarded, comment: existing.comment }
            : undefined,
          after: {
            assessmentId,
            attemptId,
            questionId,
            marksAwarded: saved.marksAwarded,
            comment: saved.comment,
            attemptTotalMarks: totalMarks,
            attemptIsGraded: isGraded,
          },
          context: ctx,
        },
        tx,
      );

      return {
        questionId,
        marksAwarded: saved.marksAwarded,
        comment: saved.comment,
        gradedAt: saved.gradedAt.toISOString(),
        attemptTotalMarks: totalMarks,
        attemptMaxMarks: maxMarks,
        attemptIsGraded: isGraded,
      };
    });
  }
}

export function subjectiveRoutes(deps: AppDeps): RouteDef[] {
  const storage: StorageProvider = deps.storage ?? createStorageFromEnv(deps.env);
  const svc = new SubjectiveService(deps.prisma, storage);

  const staffRoutes = (prefix: '/admin' | '/teacher', accessPolicy: typeof ADMIN_ONLY): RouteDef[] => [
    {
      method: 'post',
      path: `${prefix}/assessments/:id/subjective-questions`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = createSubjectiveQuestionSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const created = await svc.addQuestion(
          actor,
          idParam(req.params.id, 'Assessment'),
          body,
          auditContext(req),
        );
        sendOk(res, created, { status: 201, message: 'Subjective question added.' });
      },
    },
    {
      method: 'patch',
      path: `${prefix}/assessments/:id/subjective-questions/:questionId`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = updateSubjectiveQuestionSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.updateQuestion(
          actor,
          idParam(req.params.id, 'Assessment'),
          idParam(req.params.questionId, 'Question'),
          body,
          auditContext(req),
        );
        sendOk(res, updated, { message: 'Subjective question updated.' });
      },
    },
    {
      method: 'get',
      path: `${prefix}/assessments/:id/grading/:attemptId`,
      access: accessPolicy,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const data = await svc.getGradingSheet(
          user,
          idParam(req.params.id, 'Assessment'),
          idParam(req.params.attemptId, 'Attempt'),
        );
        sendOk(res, data);
      },
    },
    {
      method: 'put',
      path: `${prefix}/assessments/:id/grading/:attemptId/questions/:questionId`,
      access: accessPolicy,
      handler: async (req, res) => {
        const body = saveGradeSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const data = await svc.saveQuestionGrade(
          actor,
          idParam(req.params.id, 'Assessment'),
          idParam(req.params.attemptId, 'Attempt'),
          idParam(req.params.questionId, 'Question'),
          body,
          auditContext(req),
        );
        sendOk(res, data, { message: 'Grade saved.' });
      },
    },
  ];

  return [
    ...staffRoutes('/admin', ADMIN_ONLY),
    ...staffRoutes('/teacher', TEACHER_ONLY),
    {
      method: 'post',
      path: '/student/attempts/:attemptId/questions/:questionId/photos',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { file } = await parseMultipartRequest(req);
        if (!file) {
          throw badRequest(
            ErrorCode.VALIDATION_ERROR,
            'Attach a JPG or PNG image in the "file" field.',
          );
        }
        const { user } = authOf(req);
        const data = await svc.uploadAnswerPhoto(
          user,
          idParam(req.params.attemptId, 'Attempt'),
          idParam(req.params.questionId, 'Question'),
          file,
        );
        sendOk(res, data, { status: 201, message: 'Answer photo uploaded.' });
      },
    },
    {
      method: 'delete',
      path: '/student/attempts/:attemptId/photos/:photoId',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        await svc.deleteAnswerPhoto(
          user,
          idParam(req.params.attemptId, 'Attempt'),
          idParam(req.params.photoId, 'Photo'),
        );
        sendOk(res, null, { message: 'Answer photo deleted.' });
      },
    },
    {
      method: 'get',
      path: '/answer-photos/:photoId/access',
      access: ANY_AUTH,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const data = await svc.getPhotoAccess(user, idParam(req.params.photoId, 'Photo'));
        sendOk(res, data);
      },
    },
  ];
}
