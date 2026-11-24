import { Queue, Worker } from 'bullmq';
import type { NotificationKind, Prisma, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { AuditAction, writeAudit } from '../audit/audit.service.js';

export const NOTIFICATION_SWEEP_QUEUE = 'student-notification-sweep';
export const NOTIFICATION_SWEEP_JOB = 'generate-upcoming-notifications';
export const NOTIFICATION_SWEEP_SCHEDULER_ID = 'student-notification-sweep-every-5m';

export const NOTIFICATION_CLEANUP_QUEUE = 'student-notification-cleanup';
export const NOTIFICATION_CLEANUP_JOB = 'cleanup-expired-notifications';
export const NOTIFICATION_CLEANUP_SCHEDULER_ID = 'student-notification-cleanup-daily';

export const NOTIFICATION_RETENTION_DAYS = 90;

type Db = PrismaClient | Prisma.TransactionClient;

export interface CreateNotificationInput {
  studentUserId: string;
  batchId?: string | null;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string;
  reference: string;
  dedupeKey: string;
}

/**
 * Idempotently inserts a student notification if `(studentUserId, dedupeKey)` does not already exist.
 * Returns `true` if newly created, `false` if already existed.
 */
export async function createNotificationIfAbsent(
  db: Db,
  input: CreateNotificationInput,
): Promise<boolean> {
  const existing = await db.notification.findUnique({
    where: {
      studentUserId_dedupeKey: {
        studentUserId: input.studentUserId,
        dedupeKey: input.dedupeKey,
      },
    },
    select: { id: true },
  });
  if (existing) return false;

  try {
    await db.notification.create({
      data: {
        studentUserId: input.studentUserId,
        batchId: input.batchId ?? null,
        kind: input.kind,
        title: input.title.slice(0, 200),
        body: input.body.slice(0, 500),
        link: input.link.slice(0, 200),
        reference: input.reference.slice(0, 120),
        dedupeKey: input.dedupeKey.slice(0, 160),
      },
    });
    return true;
  } catch {
    // Unique constraint race safety
    return false;
  }
}

/**
 * Notifies all ACTIVE students with an ACTIVE enrolment in `batchId`.
 */
export async function notifyActiveBatchStudents(
  db: Db,
  params: {
    batchId: string;
    kind: NotificationKind;
    title: string;
    body: string;
    link: string;
    reference: string;
    dedupeKey: string;
  },
): Promise<number> {
  const enrolments = await db.enrolment.findMany({
    where: {
      batchId: params.batchId,
      status: 'ACTIVE',
      batch: { status: 'ACTIVE' },
      student: { status: 'ACTIVE', role: 'STUDENT' },
    },
    select: { studentUserId: true },
  });

  let created = 0;
  for (const e of enrolments) {
    const ok = await createNotificationIfAbsent(db, {
      studentUserId: e.studentUserId,
      batchId: params.batchId,
      kind: params.kind,
      title: params.title,
      body: params.body,
      link: params.link,
      reference: params.reference,
      dedupeKey: params.dedupeKey,
    });
    if (ok) created++;
  }
  return created;
}

/**
 * Immediate hook when a teacher or Admin marks a published LIVE class as `LIVE`.
 */
export async function notifyClassLiveNow(
  db: Db,
  cls: {
    id: string;
    batchId: string;
    title: string;
    classType: string;
    status: string;
    isPublished: boolean;
  },
): Promise<number> {
  if (!cls.isPublished || cls.classType !== 'LIVE' || cls.status !== 'LIVE') {
    return 0;
  }
  return notifyActiveBatchStudents(db, {
    batchId: cls.batchId,
    kind: 'LIVE_NOW_CLASS',
    title: `Live now: ${cls.title}`,
    body: `Your online class "${cls.title}" is LIVE now. Tap to join.`,
    link: '/student/schedule',
    reference: cls.id,
    dedupeKey: `LIVE_NOW_CLASS:${cls.id}`,
  });
}

/**
 * Immediate hook when a QUIZ is published (`QUIZ` has just opened).
 */
export async function notifyQuizOpened(
  db: Db,
  assessment: {
    id: string;
    batchId: string;
    title: string;
    type: string;
    status: string;
  },
): Promise<number> {
  if (assessment.type !== 'QUIZ' || assessment.status !== 'PUBLISHED') {
    return 0;
  }
  return notifyActiveBatchStudents(db, {
    batchId: assessment.batchId,
    kind: 'QUIZ_OPENED',
    title: `New quiz opened: ${assessment.title}`,
    body: `Practice quiz "${assessment.title}" is now open for your batch.`,
    link: '/student/assessments',
    reference: assessment.id,
    dedupeKey: `QUIZ_OPENED:${assessment.id}`,
  });
}

/**
 * Immediate hook when a TEST or SUBJECTIVE assessment result is published.
 * MUST NOT contain marks in title or body; QUIZ results get no notification.
 */
export async function notifyAssessmentResultPublished(
  db: Db,
  assessment: {
    id: string;
    batchId: string;
    title: string;
    type: string;
    resultsPublished: boolean;
  },
): Promise<number> {
  if (
    !assessment.resultsPublished ||
    (assessment.type !== 'TEST' && assessment.type !== 'SUBJECTIVE')
  ) {
    return 0;
  }
  return notifyActiveBatchStudents(db, {
    batchId: assessment.batchId,
    kind: 'RESULT_PUBLISHED',
    title: `Result published: ${assessment.title}`,
    body: `Your result for ${assessment.title} is published.`,
    link: '/student/assessments',
    reference: assessment.id,
    dedupeKey: `RESULT_PUBLISHED:${assessment.id}`,
  });
}

/**
 * Idempotent sweep job (runs every 5–10 minutes via BullMQ):
 * 1. Upcoming online class: PUBLISHED LIVE class of student's ACTIVE batches starting within the next 24 hours (`now < scheduledStart <= now + 24h`), plus any LIVE class currently in `status === 'LIVE'`.
 * 2. Upcoming test: PUBLISHED `TEST` or `SUBJECTIVE` of student's ACTIVE batches starting within the next 24 hours (`now < startAt <= now + 24h`), plus any PUBLISHED `QUIZ` that is open.
 */
export async function generateUpcomingNotifications(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<{
  upcomingClassNotifications: number;
  liveNowClassNotifications: number;
  upcomingTestNotifications: number;
  quizOpenedNotifications: number;
  totalCreated: number;
}> {
  const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  // 1a. Upcoming PUBLISHED LIVE classes starting within 24 hours
  const upcomingClasses = await prisma.classSession.findMany({
    where: {
      isPublished: true,
      classType: 'LIVE',
      status: 'SCHEDULED',
      scheduledStart: {
        gt: now,
        lte: next24h,
      },
      batch: { status: 'ACTIVE' },
    },
    select: {
      id: true,
      batchId: true,
      title: true,
      scheduledStart: true,
    },
  });

  let upcomingClassNotifications = 0;
  for (const cls of upcomingClasses) {
    upcomingClassNotifications += await notifyActiveBatchStudents(prisma, {
      batchId: cls.batchId,
      kind: 'UPCOMING_CLASS',
      title: `Upcoming online class: ${cls.title}`,
      body: `Online class "${cls.title}" starts within the next 24 hours.`,
      link: '/student/schedule',
      reference: cls.id,
      dedupeKey: `UPCOMING_CLASS:${cls.id}`,
    });
  }

  // 1b. Currently LIVE classes
  const liveClasses = await prisma.classSession.findMany({
    where: {
      isPublished: true,
      classType: 'LIVE',
      status: 'LIVE',
      batch: { status: 'ACTIVE' },
    },
    select: {
      id: true,
      batchId: true,
      title: true,
      classType: true,
      status: true,
      isPublished: true,
    },
  });

  let liveNowClassNotifications = 0;
  for (const cls of liveClasses) {
    liveNowClassNotifications += await notifyClassLiveNow(prisma, cls);
  }

  // 2a. Upcoming PUBLISHED TEST or SUBJECTIVE starting within 24 hours
  const upcomingTests = await prisma.assessment.findMany({
    where: {
      status: 'PUBLISHED',
      type: { in: ['TEST', 'SUBJECTIVE'] },
      startAt: {
        gt: now,
        lte: next24h,
      },
      batch: { status: 'ACTIVE' },
    },
    select: {
      id: true,
      batchId: true,
      title: true,
      type: true,
    },
  });

  let upcomingTestNotifications = 0;
  for (const test of upcomingTests) {
    upcomingTestNotifications += await notifyActiveBatchStudents(prisma, {
      batchId: test.batchId,
      kind: 'UPCOMING_TEST',
      title: `Upcoming test: ${test.title}`,
      body: `Your test "${test.title}" is scheduled to start within 24 hours.`,
      link: '/student/assessments',
      reference: test.id,
      dedupeKey: `UPCOMING_TEST:${test.id}`,
    });
  }

  // 2b. Open PUBLISHED QUIZZES
  const openQuizzes = await prisma.assessment.findMany({
    where: {
      status: 'PUBLISHED',
      type: 'QUIZ',
      batch: { status: 'ACTIVE' },
    },
    select: {
      id: true,
      batchId: true,
      title: true,
      type: true,
      status: true,
    },
  });

  let quizOpenedNotifications = 0;
  for (const quiz of openQuizzes) {
    quizOpenedNotifications += await notifyQuizOpened(prisma, quiz);
  }

  const totalCreated =
    upcomingClassNotifications +
    liveNowClassNotifications +
    upcomingTestNotifications +
    quizOpenedNotifications;

  if (totalCreated > 0) {
    await writeAudit(
      {
        actor: { type: 'SYSTEM_CLI', loginId: 'bullmq-notifications' },
        action: AuditAction.NOTIFICATIONS_GENERATED,
        entityType: 'Notification',
        after: {
          upcomingClassNotifications,
          liveNowClassNotifications,
          upcomingTestNotifications,
          quizOpenedNotifications,
          totalCreated,
        },
      },
      prisma,
    );
  }

  return {
    upcomingClassNotifications,
    liveNowClassNotifications,
    upcomingTestNotifications,
    quizOpenedNotifications,
    totalCreated,
  };
}

/**
 * Idempotent 90-day notification cleanup job.
 * Deletes notifications whose `createdAt` is strictly older than `now - 90 days`.
 */
export async function cleanupExpiredNotifications(
  prisma: PrismaClient,
  now: Date = new Date(),
  retentionDays: number = NOTIFICATION_RETENTION_DAYS,
): Promise<{ deletedCount: number; cutoffIso: string }> {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const res = await prisma.notification.deleteMany({
    where: {
      createdAt: { lt: cutoff },
    },
  });

  if (res.count > 0) {
    await writeAudit(
      {
        actor: { type: 'SYSTEM_CLI', loginId: 'bullmq-notification-cleanup' },
        action: AuditAction.NOTIFICATIONS_CLEANED_UP,
        entityType: 'Notification',
        after: {
          deletedCount: res.count,
          cutoffIso: cutoff.toISOString(),
        },
      },
      prisma,
    );
  }

  return {
    deletedCount: res.count,
    cutoffIso: cutoff.toISOString(),
  };
}

function parseRedisConnection(redisUrl: string) {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    maxRetriesPerRequest: null as null,
  };
}

export async function startNotificationWorkers(params: {
  redisUrl: string;
  prisma: PrismaClient;
  logger: Logger;
  sweepIntervalMs?: number;
  cleanupIntervalMs?: number;
}) {
  const connection = parseRedisConnection(params.redisUrl);

  const sweepQueue = new Queue(NOTIFICATION_SWEEP_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
    },
  });

  // Repeatable every 5 minutes (300_000 ms)
  await sweepQueue.upsertJobScheduler(
    NOTIFICATION_SWEEP_SCHEDULER_ID,
    { every: params.sweepIntervalMs ?? 5 * 60 * 1000 },
    { name: NOTIFICATION_SWEEP_JOB, data: {} },
  );

  const sweepWorker = new Worker(
    NOTIFICATION_SWEEP_QUEUE,
    async () => {
      const res = await generateUpcomingNotifications(params.prisma, new Date());
      if (res.totalCreated > 0) {
        params.logger.info(res, 'Generated upcoming student notifications');
      }
      return res;
    },
    { connection, concurrency: 1 },
  );

  sweepWorker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, err }, 'Student notification sweep job failed');
  });

  const cleanupQueue = new Queue(NOTIFICATION_CLEANUP_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  });

  await cleanupQueue.upsertJobScheduler(
    NOTIFICATION_CLEANUP_SCHEDULER_ID,
    { every: params.cleanupIntervalMs ?? 24 * 60 * 60 * 1000 },
    { name: NOTIFICATION_CLEANUP_JOB, data: {} },
  );

  const cleanupWorker = new Worker(
    NOTIFICATION_CLEANUP_QUEUE,
    async () => {
      const res = await cleanupExpiredNotifications(params.prisma, new Date());
      if (res.deletedCount > 0) {
        params.logger.info(res, 'Cleaned up expired >90d student notifications');
      }
      return res;
    },
    { connection, concurrency: 1 },
  );

  cleanupWorker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, err }, 'Student notification cleanup job failed');
  });

  const close = async () => {
    await Promise.allSettled([
      sweepWorker.close(true),
      sweepQueue.close(),
      cleanupWorker.close(true),
      cleanupQueue.close(),
    ]);
  };

  return {
    sweepQueue,
    sweepWorker,
    cleanupQueue,
    cleanupWorker,
    close,
  };
}
