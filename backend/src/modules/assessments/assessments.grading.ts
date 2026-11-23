import type { AttemptStatus, Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

export interface GradedSummary {
  totalQuestions: number;
  maxMarks: number;
  correctCount: number;
  wrongCount: number;
  unattemptedCount: number;
  positiveMarks: number;
  negativeMarksDeducted: number;
  totalMarks: number;
}

/**
 * Pure whole-number MCQ grading calculation (D-28a, D-28b):
 * - Correct answer: +question.marks (or assessment.marksPerCorrect)
 * - Wrong answer: -(assessment.negativeMarksPerWrong) if assessment.negativeMarkingEnabled, else 0
 * - Unattempted (null): 0
 */
export function computeMcqScore(params: {
  questions: Array<{ id: string; correctOptionIndex: number; marks: number | null }>;
  answers: Array<{ questionId: string; selectedOptionIndex: number | null }>;
  marksPerCorrect: number;
  negativeMarkingEnabled: boolean;
  negativeMarksPerWrong: number;
}): GradedSummary {
  const answerByQ = new Map(params.answers.map((a) => [a.questionId, a.selectedOptionIndex]));

  let maxMarks = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unattemptedCount = 0;
  let positiveMarks = 0;
  let negativeMarksDeducted = 0;

  const neg = params.negativeMarkingEnabled ? Math.max(0, params.negativeMarksPerWrong) : 0;

  for (const q of params.questions) {
    const qMarks = q.marks ?? params.marksPerCorrect;
    maxMarks += qMarks;
    const chosen = answerByQ.get(q.id);
    if (chosen === undefined || chosen === null) {
      unattemptedCount += 1;
    } else if (chosen === q.correctOptionIndex) {
      correctCount += 1;
      positiveMarks += qMarks;
    } else {
      wrongCount += 1;
      negativeMarksDeducted += neg;
    }
  }

  return {
    totalQuestions: params.questions.length,
    maxMarks,
    correctCount,
    wrongCount,
    unattemptedCount,
    positiveMarks,
    negativeMarksDeducted,
    totalMarks: positiveMarks - negativeMarksDeducted,
  };
}

/**
 * Transactional, idempotent attempt finalization & grading.
 * Safe to call multiple times: if the attempt is already SUBMITTED or AUTO_SUBMITTED,
 * returns the existing attempt without modifying it.
 */
export async function finalizeAttempt(
  prisma: PrismaClient,
  attemptId: string,
  targetStatus: Extract<AttemptStatus, 'SUBMITTED' | 'AUTO_SUBMITTED'>,
  submittedAt: Date = new Date(),
) {
  return prisma.$transaction(async (tx) => finalizeAttemptInTx(tx, attemptId, targetStatus, submittedAt));
}

export async function finalizeAttemptInTx(
  tx: Db,
  attemptId: string,
  targetStatus: Extract<AttemptStatus, 'SUBMITTED' | 'AUTO_SUBMITTED'>,
  submittedAt: Date = new Date(),
) {
  const attempt = await tx.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: {
      assessment: {
        include: {
          questions: {
            select: { id: true, correctOptionIndex: true, marks: true },
          },
        },
      },
      answers: {
        select: { questionId: true, selectedOptionIndex: true },
      },
      subjectivePhotos: {
        where: { deletedAt: null },
        select: { id: true },
      },
    },
  });
  if (!attempt) return null;

  // Idempotency guard: already finalized
  if (attempt.status !== 'IN_PROGRESS') {
    return attempt;
  }

  if (attempt.assessment.type === 'SUBJECTIVE') {
    const maxMarks = attempt.assessment.questions.reduce(
      (sum, q) => sum + (q.marks ?? attempt.assessment.marksPerCorrect),
      0,
    );
    const hasPhotos = attempt.subjectivePhotos.length > 0;

    // 0 photos => NOT ATTEMPTED (0 marks, no grading needed); >= 1 photo => awaiting manual grading
    const updatedCount = await tx.assessmentAttempt.updateMany({
      where: { id: attemptId, status: 'IN_PROGRESS' },
      data: {
        status: targetStatus,
        submittedAt,
        totalQuestions: attempt.assessment.questions.length,
        maxMarks,
        correctCount: 0,
        wrongCount: 0,
        unattemptedCount: hasPhotos ? 0 : attempt.assessment.questions.length,
        positiveMarks: 0,
        negativeMarksDeducted: 0,
        totalMarks: 0,
        isGraded: !hasPhotos,
      },
    });

    if (updatedCount.count === 0) {
      return tx.assessmentAttempt.findUnique({ where: { id: attemptId } });
    }
    return tx.assessmentAttempt.findUnique({ where: { id: attemptId } });
  }

  const score = computeMcqScore({
    questions: attempt.assessment.questions,
    answers: attempt.answers,
    marksPerCorrect: attempt.assessment.marksPerCorrect,
    negativeMarkingEnabled: attempt.assessment.negativeMarkingEnabled,
    negativeMarksPerWrong: attempt.assessment.negativeMarksPerWrong,
  });

  // Conditional update ensures concurrent sweeps/submits never double-finalize
  const updatedCount = await tx.assessmentAttempt.updateMany({
    where: { id: attemptId, status: 'IN_PROGRESS' },
    data: {
      status: targetStatus,
      submittedAt,
      totalQuestions: score.totalQuestions,
      maxMarks: score.maxMarks,
      correctCount: score.correctCount,
      wrongCount: score.wrongCount,
      unattemptedCount: score.unattemptedCount,
      positiveMarks: score.positiveMarks,
      negativeMarksDeducted: score.negativeMarksDeducted,
      totalMarks: score.totalMarks,
      isGraded: true,
    },
  });

  if (updatedCount.count === 0) {
    return tx.assessmentAttempt.findUnique({ where: { id: attemptId } });
  }

  return tx.assessmentAttempt.findUnique({ where: { id: attemptId } });
}

/**
 * Idempotent periodic auto-submit sweep (D-28a):
 * Finds all IN_PROGRESS attempts whose deadlineAt <= now and finalizes them as AUTO_SUBMITTED.
 * Safe to run twice: already-finalized attempts are skipped (returns `{ sweptCount }`).
 */
export async function sweepExpiredAttempts(
  prisma: PrismaClient,
  now: Date = new Date(),
  assessmentId?: string,
): Promise<{ sweptCount: number }> {
  const expired = await prisma.assessmentAttempt.findMany({
    where: {
      status: 'IN_PROGRESS',
      deadlineAt: { lte: now },
      ...(assessmentId ? { assessmentId } : {}),
    },
    select: { id: true, deadlineAt: true },
    take: 500,
  });

  let sweptCount = 0;
  for (const item of expired) {
    const before = await prisma.assessmentAttempt.findUnique({
      where: { id: item.id },
      select: { status: true },
    });
    if (before?.status !== 'IN_PROGRESS') continue;
    await finalizeAttempt(prisma, item.id, 'AUTO_SUBMITTED', item.deadlineAt ?? now);
    sweptCount += 1;
  }

  return { sweptCount };
}
