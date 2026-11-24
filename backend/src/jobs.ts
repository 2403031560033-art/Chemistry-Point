import { Queue, Worker } from 'bullmq';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { StorageProvider } from './lib/supabase-storage.js';
import {
  startAnswerPhotoCleanupWorker,
} from './modules/assessments/assessments.cleanup.js';
import { sweepExpiredAttempts } from './modules/assessments/assessments.grading.js';
import { startFeeReminderWorker } from './modules/fees/fees.reminders.js';
import { startNotificationWorkers } from './modules/notifications/notifications.service.js';

export const ASSESSMENT_SWEEP_QUEUE = 'assessment-auto-submit';
export const ASSESSMENT_SWEEP_JOB = 'sweep-expired-attempts';
export const ASSESSMENT_SWEEP_SCHEDULER_ID = 'assessment-auto-submit-every-1m';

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

export async function startAssessmentAutoSubmitWorker(params: {
  redisUrl: string;
  prisma: PrismaClient;
  logger: Logger;
  intervalMs?: number;
}) {
  const connection = parseRedisConnection(params.redisUrl);
  const queue = new Queue(ASSESSMENT_SWEEP_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
    },
  });

  await queue.upsertJobScheduler(
    ASSESSMENT_SWEEP_SCHEDULER_ID,
    { every: params.intervalMs ?? 60_000 },
    { name: ASSESSMENT_SWEEP_JOB, data: {} },
  );

  const worker = new Worker(
    ASSESSMENT_SWEEP_QUEUE,
    async () => {
      const res = await sweepExpiredAttempts(params.prisma, new Date());
      if (res.sweptCount > 0) {
        params.logger.info(res, 'Auto-submitted expired assessment attempts');
      }
      return res;
    },
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, err }, 'Assessment auto-submit sweep job failed');
  });

  const close = async () => {
    await worker.close(true).catch(() => undefined);
    await queue.close().catch(() => undefined);
  };

  return { queue, worker, close };
}

/**
 * Registers and starts all 3 repeatable BullMQ background jobs:
 * 1. `assessment-auto-submit` (scheduler ID `assessment-auto-submit-every-1m`, every 60s)
 * 2. `subjective-photo-cleanup` (scheduler ID `subjective-photo-cleanup-daily`, every 24h)
 * 3. `fee-reminder-queue` (scheduler ID `fee-reminder-daily`, every 24h)
 *
 * Restart-safe: `queue.upsertJobScheduler(schedulerId, ...)` updates the single Redis scheduler
 * entry in-place by its deterministic ID, so server restarts never create duplicate schedules,
 * duplicate jobs, or duplicate reminders.
 */
export async function startBackgroundJobs(params: {
  redisUrl: string;
  prisma: PrismaClient;
  storage: StorageProvider;
  logger: Logger;
}) {
  const [autoSubmit, photoCleanup, feeReminders, notifications] = await Promise.all([
    startAssessmentAutoSubmitWorker({
      redisUrl: params.redisUrl,
      prisma: params.prisma,
      logger: params.logger,
    }),
    startAnswerPhotoCleanupWorker({
      redisUrl: params.redisUrl,
      prisma: params.prisma,
      storage: params.storage,
      logger: params.logger,
    }),
    startFeeReminderWorker({
      redisUrl: params.redisUrl,
      prisma: params.prisma,
      logger: params.logger,
    }),
    startNotificationWorkers({
      redisUrl: params.redisUrl,
      prisma: params.prisma,
      logger: params.logger,
    }),
  ]);

  params.logger.info(
    {
      queues: [
        autoSubmit.queue.name,
        photoCleanup.queue.name,
        feeReminders.queue.name,
        notifications.sweepQueue.name,
        notifications.cleanupQueue.name,
      ],
    },
    'BullMQ repeatable background job schedulers registered and workers started',
  );

  const close = async () => {
    await Promise.allSettled([
      autoSubmit.close(),
      photoCleanup.close(),
      feeReminders.close(),
      notifications.close(),
    ]);
  };

  return {
    autoSubmit,
    photoCleanup,
    feeReminders,
    notifications,
    close,
  };
}
