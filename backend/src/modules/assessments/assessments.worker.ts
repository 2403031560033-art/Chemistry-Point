import { Queue, Worker } from 'bullmq';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { sweepExpiredAttempts } from './assessments.grading.js';

export const ASSESSMENT_SWEEP_QUEUE = 'assessment-auto-submit';
export const ASSESSMENT_SWEEP_JOB = 'sweep-expired-attempts';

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

/**
 * Starts the BullMQ repeatable auto-submit sweep worker (every 60 seconds).
 * Idempotent: running the sweep multiple times or overlapping with lazy finalization
 * never double-submits or corrupts attempt scores.
 */
export async function startAssessmentAutoSubmitWorker(params: {
  redisUrl: string;
  prisma: PrismaClient;
  logger: Logger;
  intervalMs?: number;
}) {
  const connection = parseRedisConnection(params.redisUrl);
  const queue = new Queue(ASSESSMENT_SWEEP_QUEUE, { connection });

  await queue.upsertJobScheduler(
    'assessment-auto-submit-scheduler',
    { every: params.intervalMs ?? 60_000 },
    { name: ASSESSMENT_SWEEP_JOB, data: {} },
  );

  const worker = new Worker(
    ASSESSMENT_SWEEP_QUEUE,
    async () => {
      const { sweptCount } = await sweepExpiredAttempts(params.prisma, new Date());
      if (sweptCount > 0) {
        params.logger.info({ sweptCount }, 'Auto-submitted expired assessment attempts');
      }
      return { sweptCount };
    },
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, err }, 'Assessment auto-submit sweep job failed');
  });

  const close = async () => {
    await worker.close().catch(() => undefined);
    await queue.close().catch(() => undefined);
  };

  return { queue, worker, close };
}
