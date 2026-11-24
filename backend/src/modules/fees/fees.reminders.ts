import { Queue, Worker } from 'bullmq';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { getIstDateString } from '../../lib/time.js';
import { AuditAction, writeAudit } from '../audit/audit.service.js';
import { createNotificationIfAbsent } from '../notifications/notifications.service.js';
import { evaluateReminderSchedule } from './fees.calc.js';

export const FEE_REMINDER_QUEUE = 'fee-reminder-queue';
export const FEE_REMINDER_JOB = 'generate-in-app-fee-reminders';

export interface FeeReminderJobResult {
  todayIst: string;
  scannedInstalments: number;
  createdCount: number;
}

function formatRupeesFromPaise(paise: number): string {
  const rupees = (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
  return `₹${rupees}`;
}

/**
 * Phase 6 (D-25): Idempotent in-app fee reminder generator.
 * - Reminders are IN-APP ONLY (no SMS, WhatsApp, or email; never claims external delivery).
 * - Triggers:
 *   1. 5 days before an unpaid instalment's due date (`BEFORE_5_DAYS`)
 *   2. On the due date (`ON_DUE_DATE`)
 *   3. Every 7 days while overdue (`OVERDUE_DAY_7`, `OVERDUE_DAY_14`, ...)
 * - Enforced unique by `(instalmentId, triggerDateIst)` so running twice on the same day
 *   creates zero duplicate reminders.
 * - Never modifies user status or blocks login/access (D-10).
 */
export async function generateFeeReminders(
  prisma: PrismaClient,
  todayIst: string = getIstDateString(new Date()),
): Promise<FeeReminderJobResult> {
  const instalments = await prisma.feeInstalment.findMany({
    where: {
      feeAccount: {
        student: { status: 'ACTIVE' },
      },
    },
    include: {
      allocations: { select: { allocatedPaise: true } },
      feeAccount: {
        select: {
          id: true,
          studentUserId: true,
          course: { select: { title: true } },
        },
      },
    },
  });

  let createdCount = 0;

  for (const inst of instalments) {
    const paidPaise = inst.allocations.reduce((sum, a) => sum + a.allocatedPaise, 0);
    const unpaidPaise = Math.max(0, inst.amountPaise - paidPaise);
    if (unpaidPaise <= 0) continue;

    const sched = evaluateReminderSchedule(inst.dueDate, todayIst);
    if (!sched.shouldCreate || !sched.triggerKind) continue;

    const amountLabel = formatRupeesFromPaise(unpaidPaise);
    const courseTitle = inst.feeAccount.course.title;
    const message =
      sched.daysDelta < 0
        ? `Upcoming fee instalment #${inst.instalmentNumber} (${amountLabel}) for ${courseTitle} is due on ${inst.dueDate}.`
        : sched.daysDelta === 0
          ? `Fee instalment #${inst.instalmentNumber} (${amountLabel}) for ${courseTitle} is due today (${inst.dueDate}).`
          : `Fee instalment #${inst.instalmentNumber} (${amountLabel}) for ${courseTitle} was due on ${inst.dueDate} (${sched.daysDelta} days overdue).`;

    const existing = await prisma.feeReminder.findUnique({
      where: {
        instalmentId_triggerDateIst: {
          instalmentId: inst.id,
          triggerDateIst: todayIst,
        },
      },
      select: { id: true },
    });

    if (!existing) {
      try {
        await prisma.feeReminder.create({
          data: {
            studentUserId: inst.feeAccount.studentUserId,
            feeAccountId: inst.feeAccount.id,
            instalmentId: inst.id,
            triggerKind: sched.triggerKind,
            triggerDateIst: todayIst,
            dueDate: inst.dueDate,
            unpaidPaise,
            message,
          },
        });
        createdCount += 1;
      } catch {
        // Unique constraint race guard: already created by concurrent worker run
      }
    }

    // Phase 7B (D-26c): Also create the corresponding in-app Notification in the same idempotent job
    await createNotificationIfAbsent(prisma, {
      studentUserId: inst.feeAccount.studentUserId,
      batchId: null,
      kind: 'FEE_REMINDER',
      title: `Fee reminder: ${courseTitle} (Instalment #${inst.instalmentNumber})`,
      body: message,
      link: '/student/fees',
      reference: inst.id,
      dedupeKey: `FEE_REMINDER:${inst.id}:${todayIst}`,
    });
  }

  if (createdCount > 0) {
    await writeAudit(
      {
        actor: { type: 'SYSTEM_CLI', loginId: 'bullmq-fee-reminders' },
        action: AuditAction.FEE_REMINDERS_GENERATED,
        entityType: 'FeeReminder',
        after: { todayIst, createdCount },
      },
      prisma,
    );
  }

  return {
    todayIst,
    scannedInstalments: instalments.length,
    createdCount,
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

export async function startFeeReminderWorker(params: {
  redisUrl: string;
  prisma: PrismaClient;
  logger: Logger;
  intervalMs?: number;
}) {
  const connection = parseRedisConnection(params.redisUrl);
  const queue = new Queue(FEE_REMINDER_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  });

  await queue.upsertJobScheduler(
    'fee-reminder-daily',
    { every: params.intervalMs ?? 24 * 60 * 60 * 1000 },
    { name: FEE_REMINDER_JOB, data: {} },
  );

  const worker = new Worker(
    FEE_REMINDER_QUEUE,
    async (job) => {
      const targetDate =
        typeof job.data?.todayIst === 'string'
          ? job.data.todayIst
          : getIstDateString(new Date());
      const res = await generateFeeReminders(params.prisma, targetDate);
      if (res.createdCount > 0) {
        params.logger.info(res, 'Generated in-app fee reminders');
      }
      return res;
    },
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, err }, 'In-app fee reminder job failed');
  });

  const close = async () => {
    await worker.close(true).catch(() => undefined);
    await queue.close().catch(() => undefined);
  };

  return { queue, worker, close };
}
