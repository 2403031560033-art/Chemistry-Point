import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';

const STUDENT_ONLY = access(['STUDENT']);

const idParamSchema = z.object({
  id: z.string().uuid(),
});

function idParam(raw: unknown): string {
  const parsed = idParamSchema.safeParse({ id: raw });
  if (!parsed.success) throw notFound('Notification not found.');
  return parsed.data.id;
}

async function getActiveBatchIdsForStudent(
  prisma: PrismaClient,
  studentUserId: string,
): Promise<string[]> {
  const enrolments = await prisma.enrolment.findMany({
    where: {
      studentUserId,
      status: 'ACTIVE',
      batch: { status: 'ACTIVE' },
    },
    select: { batchId: true },
  });
  return enrolments.map((e) => e.batchId);
}

/**
 * Scope filter: a student sees ONLY their own notifications, and for batch-scoped notifications
 * (`batchId !== null`), ONLY for batches where the student currently holds an ACTIVE enrolment.
 */
function buildStudentNotificationWhere(studentUserId: string, activeBatchIds: string[]) {
  return {
    studentUserId,
    OR: [{ batchId: null }, { batchId: { in: activeBatchIds } }],
  };
}

export function notificationRoutes({ prisma }: AppDeps): RouteDef[] {
  return [
    {
      method: 'get',
      path: '/student/notifications',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const activeBatchIds = await getActiveBatchIdsForStudent(prisma, user.id);
        const where = buildStudentNotificationWhere(user.id, activeBatchIds);

        const [notifications, unreadCount] = await Promise.all([
          prisma.notification.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: 100,
          }),
          prisma.notification.count({
            where: {
              ...where,
              readAt: null,
            },
          }),
        ]);

        sendOk(res, {
          unreadCount,
          notifications,
        });
      },
    },

    {
      method: 'patch',
      path: '/student/notifications/:id/read',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const id = idParam(req.params.id);

        const existing = await prisma.notification.findUnique({
          where: { id },
        });
        if (!existing) {
          throw notFound('Notification not found.');
        }
        if (existing.studentUserId !== user.id) {
          throw forbidden('You can access only your own notifications.');
        }

        if (existing.batchId) {
          const activeBatchIds = await getActiveBatchIdsForStudent(prisma, user.id);
          if (!activeBatchIds.includes(existing.batchId)) {
            throw forbidden('You no longer have an active enrolment in this batch.');
          }
        }

        const updated = existing.readAt
          ? existing
          : await prisma.notification.update({
              where: { id },
              data: { readAt: new Date() },
            });

        const activeBatchIds = await getActiveBatchIdsForStudent(prisma, user.id);
        const unreadCount = await prisma.notification.count({
          where: {
            ...buildStudentNotificationWhere(user.id, activeBatchIds),
            readAt: null,
          },
        });

        sendOk(res, {
          notification: updated,
          unreadCount,
        });
      },
    },

    {
      method: 'post',
      path: '/student/notifications/read-all',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const activeBatchIds = await getActiveBatchIdsForStudent(prisma, user.id);
        const where = buildStudentNotificationWhere(user.id, activeBatchIds);

        const result = await prisma.notification.updateMany({
          where: {
            ...where,
            readAt: null,
          },
          data: {
            readAt: new Date(),
          },
        });

        sendOk(res, {
          markedReadCount: result.count,
          unreadCount: 0,
        });
      },
    },
  ];
}
