import { Queue, Worker } from 'bullmq';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { StorageProvider } from '../../lib/supabase-storage.js';
import { AuditAction, writeAudit } from '../audit/audit.service.js';

export const PHOTO_RETENTION_DAYS = 60;
export const UNPUBLISHED_PHOTO_RETENTION_DAYS = 120;
export const PHOTO_CLEANUP_QUEUE = 'subjective-photo-cleanup';
export const PHOTO_CLEANUP_JOB = 'cleanup-expired-answer-photos';

export interface PhotoCleanupResult {
  deletedCount: number;
  failedCount: number;
  eligibleCount: number;
}

/**
 * Phase 5C (D-28f): Deletes handwritten answer photos from private Supabase Storage
 * 60 days after `Assessment.resultsPublishedAt` (or 120 days after `Assessment.endAt`
 * if results are never published), marks `deletedAt` in PostgreSQL,
 * and keeps all marks, comments, and attempt records intact.
 *
 * - Idempotent: already-deleted photos (`deletedAt != null`) are never touched again.
 * - Retry-safe: if `storage.deleteObject` throws for a photo, `deleteFailedCount` is incremented
 *   and `deletedAt` remains null so the next run / BullMQ retry will delete it.
 */
export async function cleanupExpiredAnswerPhotos(
  prisma: PrismaClient,
  storage: StorageProvider,
  now: Date = new Date(),
  retentionDays: number = PHOTO_RETENTION_DAYS,
  unpublishedRetentionDays: number = UNPUBLISHED_PHOTO_RETENTION_DAYS,
): Promise<PhotoCleanupResult> {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const unpublishedCutoff = new Date(
    now.getTime() - unpublishedRetentionDays * 24 * 60 * 60 * 1000,
  );

  const candidates = await prisma.subjectiveAnswerPhoto.findMany({
    where: {
      deletedAt: null,
      attempt: {
        assessment: {
          OR: [
            {
              resultsPublished: true,
              resultsPublishedAt: { lte: cutoff },
            },
            {
              resultsPublished: false,
              endAt: { lte: unpublishedCutoff },
            },
          ],
        },
      },
    },
    select: {
      id: true,
      storagePath: true,
      attemptId: true,
    },
    take: 500,
  });

  let deletedCount = 0;
  let failedCount = 0;

  for (const photo of candidates) {
    try {
      await storage.deleteObject(photo.storagePath);
      await prisma.subjectiveAnswerPhoto.update({
        where: { id: photo.id },
        data: { deletedAt: now },
      });
      deletedCount += 1;
    } catch {
      failedCount += 1;
      await prisma.subjectiveAnswerPhoto
        .update({
          where: { id: photo.id },
          data: { deleteFailedCount: { increment: 1 } },
        })
        .catch(() => undefined);
    }
  }

  if (deletedCount > 0) {
    await writeAudit(
      {
        actor: { type: 'SYSTEM_CLI', loginId: 'bullmq-cleanup' },
        action: AuditAction.ANSWER_PHOTOS_CLEANED_UP,
        entityType: 'SubjectiveAnswerPhoto',
        after: { deletedCount, failedCount, cutoff: cutoff.toISOString() },
      },
      prisma,
    );
  }

  return {
    deletedCount,
    failedCount,
    eligibleCount: candidates.length,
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

export async function startAnswerPhotoCleanupWorker(params: {
  redisUrl: string;
  prisma: PrismaClient;
  storage: StorageProvider;
  logger: Logger;
  intervalMs?: number;
}) {
  const connection = parseRedisConnection(params.redisUrl);
  const queue = new Queue(PHOTO_CLEANUP_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  });

  await queue.upsertJobScheduler(
    'subjective-photo-cleanup-daily',
    { every: params.intervalMs ?? 24 * 60 * 60 * 1000 },
    { name: PHOTO_CLEANUP_JOB, data: {} },
  );

  const worker = new Worker(
    PHOTO_CLEANUP_QUEUE,
    async () => {
      const result = await cleanupExpiredAnswerPhotos(params.prisma, params.storage, new Date());
      if (result.failedCount > 0) {
        // Throw so BullMQ retries failed deletions with exponential backoff
        throw new Error(
          `Cleanup completed with ${result.failedCount} failed photo deletion(s); scheduling retry.`,
        );
      }
      if (result.deletedCount > 0) {
        params.logger.info(result, 'Cleaned up expired subjective answer photos');
      }
      return result;
    },
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, err }, 'Subjective photo cleanup job failed');
  });

  const close = async () => {
    await worker.close(true).catch(() => undefined);
    await queue.close().catch(() => undefined);
  };

  return { queue, worker, close };
}
