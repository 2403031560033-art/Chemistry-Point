import type {
  PlannerTaskStatus,
  PlannerTopicLevel,
  PrismaClient,
  RecommendationStatus,
  User,
} from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { AppError, ErrorCode, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { getIstDateString } from '../../lib/time.js';
import { AuditAction, writeAudit } from '../audit/audit.service.js';
import {
  addDaysYmd,
  generateDeterministicWeeklyPlan,
  getMondayOfIstWeek,
} from './planner.engine.js';

const STUDENT_ONLY = access(['STUDENT']);
const TEACHER_ONLY = access(['TEACHER']);
const ADMIN_ONLY = access(['ADMIN']);
const STAFF_ADMIN_OR_TEACHER = access(['ADMIN', 'TEACHER']);
const REPORT_VIEWERS = access(['ADMIN', 'TEACHER', 'STUDENT']);

const ymdRegex = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const dayHourField = z.coerce
  .number()
  .int('Study hours must be a whole number.')
  .min(0, 'Study hours must be between 0 and 16.')
  .max(16, 'Study hours cannot exceed 16 hours per day.');

const checkInTopicSchema = z
  .object({
    topicName: z
      .string()
      .trim()
      .min(1, 'Topic name is required.')
      .max(100, 'Topic name cannot exceed 100 characters.'),
    level: z.enum(['WEAK', 'OK', 'STRONG']),
    note: optionalText(500),
  })
  .strict();

const createCheckInSchema = z
  .object({
    weekStartDate: z
      .string()
      .trim()
      .regex(ymdRegex, 'weekStartDate must be in YYYY-MM-DD format.')
      .optional(),
    monHours: dayHourField,
    tueHours: dayHourField,
    wedHours: dayHourField,
    thuHours: dayHourField,
    friHours: dayHourField,
    satHours: dayHourField,
    sunHours: dayHourField,
    topics: z
      .array(checkInTopicSchema)
      .min(1, 'At least 1 topic is required.')
      .max(30, 'At most 30 topics can be added per week.'),
    goalText: optionalText(500),
    nextTestDate: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z
        .string()
        .trim()
        .regex(ymdRegex, 'nextTestDate must be in YYYY-MM-DD format.')
        .nullable()
        .optional(),
    ),
  })
  .strict();

const updateTaskSchema = z
  .object({
    status: z.enum(['PENDING', 'COMPLETED', 'SKIPPED']).optional(),
    durationMinutes: z.coerce
      .number()
      .int('Duration must be a whole number of minutes.')
      .min(15, 'Duration must be at least 15 minutes.')
      .max(240, 'Duration cannot exceed 240 minutes per block.')
      .refine((m) => m % 15 === 0, 'Duration must be in 15-minute increments.')
      .optional(),
    topicName: z
      .string()
      .trim()
      .min(1, 'Topic name cannot be empty.')
      .max(100, 'Topic name cannot exceed 100 characters.')
      .optional(),
    dayIndex: z.coerce
      .number()
      .int()
      .min(0, 'dayIndex must be 0 (Monday) to 6 (Sunday).')
      .max(6, 'dayIndex must be 0 (Monday) to 6 (Sunday).')
      .optional(),
  })
  .strict();

const weekParamSchema = z.object({
  weekStartDate: z.string().trim().regex(ymdRegex, 'weekStartDate must be YYYY-MM-DD.'),
});

const studentReportQuerySchema = z.object({
  weekStartDate: z.string().trim().regex(ymdRegex).optional(),
});

const studentParamSchema = z.object({
  studentUserId: z.string().uuid(),
});

const idParamSchema = z.object({
  id: z.string().uuid(),
});

function studentIdParam(raw: unknown): string {
  const parsed = studentParamSchema.safeParse({ studentUserId: raw });
  if (!parsed.success) throw notFound('Student not found.');
  return parsed.data.studentUserId;
}

function idParam(raw: unknown, label = 'Resource not found.'): string {
  const parsed = idParamSchema.safeParse({ id: raw });
  if (!parsed.success) throw notFound(label);
  return parsed.data.id;
}

const candidatesQuerySchema = z.object({
  batchId: z.string().uuid().optional(),
});

const createRecommendationSchema = z
  .object({
    studentUserId: z.string().uuid('Select a valid student.'),
    batchId: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().uuid().optional(),
    ),
    note: z
      .string()
      .trim()
      .min(1, 'A recommendation note is required.')
      .max(1000, 'Recommendation note cannot exceed 1000 characters.'),
  })
  .strict();

const decideRecommendationSchema = z
  .object({
    status: z.enum(['APPROVED', 'DECLINED']),
    decisionNote: optionalText(500),
  })
  .strict();

const DAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

async function hasActiveRankerEnrolment(prisma: PrismaClient, studentUserId: string): Promise<boolean> {
  const count = await prisma.enrolment.count({
    where: {
      studentUserId,
      status: 'ACTIVE',
      batch: {
        type: 'RANKER',
        status: 'ACTIVE',
      },
    },
  });
  return count > 0;
}

async function requireActiveRankerStudent(prisma: PrismaClient, studentUserId: string): Promise<void> {
  const ok = await hasActiveRankerEnrolment(prisma, studentUserId);
  if (!ok) {
    throw new AppError(
      403,
      ErrorCode.RANKER_ONLY_FEATURE,
      'The weekly planner is available only to students with an active Ranker Batch enrolment.',
    );
  }
}

async function assertReportReadAccess(
  prisma: PrismaClient,
  viewer: User,
  targetStudentUserId: string,
): Promise<void> {
  if (viewer.role === 'ADMIN') {
    return;
  }
  if (viewer.role === 'STUDENT') {
    if (viewer.id !== targetStudentUserId) {
      throw forbidden('Students can view only their own weekly planner reports.');
    }
    await requireActiveRankerStudent(prisma, viewer.id);
    return;
  }
  if (viewer.role === 'TEACHER') {
    const sharedRankerBatch = await prisma.enrolment.findFirst({
      where: {
        studentUserId: targetStudentUserId,
        status: 'ACTIVE',
        batch: {
          type: 'RANKER',
          status: 'ACTIVE',
          batchTeachers: {
            some: { teacherUserId: viewer.id },
          },
        },
      },
      select: { id: true },
    });
    if (!sharedRankerBatch) {
      throw forbidden(
        'You can view weekly planner reports only for Ranker Batch students in your assigned Ranker batches.',
      );
    }
    return;
  }
  throw forbidden('You do not have permission to view weekly planner reports.');
}

interface TaskRowForCalc {
  id: string;
  topicId: string | null;
  dayIndex: number;
  dateIst: string;
  sortOrder: number;
  topicName: string;
  level: PlannerTopicLevel;
  durationMinutes: number;
  plannedMinutes: number;
  isRevision: boolean;
  reasonText: string;
  status: PlannerTaskStatus;
  completedAt: Date | null;
  skippedAt: Date | null;
  history?: Array<{
    id: string;
    action: string;
    fromStatus: PlannerTaskStatus | null;
    toStatus: PlannerTaskStatus;
    fromDayIndex: number | null;
    toDayIndex: number;
    fromDurationMinutes: number | null;
    toDurationMinutes: number;
    fromTopicName: string | null;
    toTopicName: string;
    createdAt: Date;
  }>;
}

function buildWeeklyReportAndLiveProgress(params: {
  checkIn: {
    id: string;
    studentUserId: string;
    weekStartDate: string;
    weekEndDate: string;
    monHours: number;
    tueHours: number;
    wedHours: number;
    thuHours: number;
    friHours: number;
    satHours: number;
    sunHours: number;
    goalText: string | null;
    nextTestDate: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  topics: Array<{
    id: string;
    sortOrder: number;
    topicName: string;
    level: PlannerTopicLevel;
    note: string | null;
  }>;
  tasks: TaskRowForCalc[];
  todayIst: string;
}) {
  const { checkIn, topics, tasks, todayIst } = params;
  const dailyAvailableHours = [
    checkIn.monHours,
    checkIn.tueHours,
    checkIn.wedHours,
    checkIn.thuHours,
    checkIn.friHours,
    checkIn.satHours,
    checkIn.sunHours,
  ];

  let overallPlannedMinutes = 0;
  let overallCompletedMinutes = 0;
  let overallSkippedMinutes = 0;
  let overallPendingMinutes = 0;
  let completedTaskCount = 0;
  let skippedTaskCount = 0;
  let pendingTaskCount = 0;

  for (const t of tasks) {
    overallPlannedMinutes += t.durationMinutes;
    if (t.status === 'COMPLETED') {
      overallCompletedMinutes += t.durationMinutes;
      completedTaskCount++;
    } else if (t.status === 'SKIPPED') {
      overallSkippedMinutes += t.durationMinutes;
      skippedTaskCount++;
    } else {
      overallPendingMinutes += t.durationMinutes;
      pendingTaskCount++;
    }
  }

  const overallCompletionPercentage =
    overallPlannedMinutes > 0
      ? Math.round((overallCompletedMinutes / overallPlannedMinutes) * 10000) / 100
      : 0;

  const dailyBreakdown = Array.from({ length: 7 }, (_, dayIndex) => {
    const dateIst = addDaysYmd(checkIn.weekStartDate, dayIndex);
    const availableHours = dailyAvailableHours[dayIndex] ?? 0;
    const availableMinutes = availableHours * 60;
    const dayTasks = tasks
      .filter((t) => t.dayIndex === dayIndex)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

    let plannedMinutes = 0;
    let completedMinutes = 0;
    let skippedMinutes = 0;
    let pendingMinutes = 0;
    let skippedCount = 0;
    let completedCount = 0;

    for (const t of dayTasks) {
      plannedMinutes += t.durationMinutes;
      if (t.status === 'COMPLETED') {
        completedMinutes += t.durationMinutes;
        completedCount++;
      } else if (t.status === 'SKIPPED') {
        skippedMinutes += t.durationMinutes;
        skippedCount++;
      } else {
        pendingMinutes += t.durationMinutes;
      }
    }

    const completionPercentage =
      plannedMinutes > 0 ? Math.round((completedMinutes / plannedMinutes) * 10000) / 100 : 0;

    return {
      dayIndex,
      dayLabel: DAY_LABELS[dayIndex]!,
      dateIst,
      isToday: dateIst === todayIst,
      availableHours,
      availableMinutes,
      plannedMinutes,
      completedMinutes,
      skippedMinutes,
      pendingMinutes,
      taskCount: dayTasks.length,
      completedCount,
      skippedCount,
      completionPercentage,
    };
  });

  const topicMap = new Map<
    string,
    {
      topicId: string | null;
      topicName: string;
      level: PlannerTopicLevel;
      note: string | null;
      plannedMinutes: number;
      completedMinutes: number;
      skippedMinutes: number;
      pendingMinutes: number;
      taskCount: number;
      completedCount: number;
      skippedCount: number;
    }
  >();

  for (const top of topics) {
    const key = top.topicName.toLowerCase();
    if (!topicMap.has(key)) {
      topicMap.set(key, {
        topicId: top.id,
        topicName: top.topicName,
        level: top.level,
        note: top.note,
        plannedMinutes: 0,
        completedMinutes: 0,
        skippedMinutes: 0,
        pendingMinutes: 0,
        taskCount: 0,
        completedCount: 0,
        skippedCount: 0,
      });
    }
  }

  for (const t of tasks) {
    const key = t.topicName.toLowerCase();
    let entry = topicMap.get(key);
    if (!entry) {
      entry = {
        topicId: t.topicId,
        topicName: t.topicName,
        level: t.level,
        note: null,
        plannedMinutes: 0,
        completedMinutes: 0,
        skippedMinutes: 0,
        pendingMinutes: 0,
        taskCount: 0,
        completedCount: 0,
        skippedCount: 0,
      };
      topicMap.set(key, entry);
    }
    entry.plannedMinutes += t.durationMinutes;
    entry.taskCount++;
    if (t.status === 'COMPLETED') {
      entry.completedMinutes += t.durationMinutes;
      entry.completedCount++;
    } else if (t.status === 'SKIPPED') {
      entry.skippedMinutes += t.durationMinutes;
      entry.skippedCount++;
    } else {
      entry.pendingMinutes += t.durationMinutes;
    }
  }

  const perTopic = Array.from(topicMap.values()).map((entry) => ({
    ...entry,
    completionPercentage:
      entry.plannedMinutes > 0
        ? Math.round((entry.completedMinutes / entry.plannedMinutes) * 10000) / 100
        : 0,
  }));

  const todayTasks = tasks
    .filter((t) => t.dateIst === todayIst)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  return {
    checkIn: {
      id: checkIn.id,
      studentUserId: checkIn.studentUserId,
      weekStartDate: checkIn.weekStartDate,
      weekEndDate: checkIn.weekEndDate,
      monHours: checkIn.monHours,
      tueHours: checkIn.tueHours,
      wedHours: checkIn.wedHours,
      thuHours: checkIn.thuHours,
      friHours: checkIn.friHours,
      satHours: checkIn.satHours,
      sunHours: checkIn.sunHours,
      totalAvailableHours: dailyAvailableHours.reduce((a, b) => a + b, 0),
      totalAvailableMinutes: dailyAvailableHours.reduce((a, b) => a + b, 0) * 60,
      goalText: checkIn.goalText,
      nextTestDate: checkIn.nextTestDate,
      createdAt: checkIn.createdAt,
      updatedAt: checkIn.updatedAt,
    },
    topics,
    tasks: tasks.map((t) => ({
      id: t.id,
      topicId: t.topicId,
      dayIndex: t.dayIndex,
      dayLabel: DAY_LABELS[t.dayIndex] ?? 'Monday',
      dateIst: t.dateIst,
      sortOrder: t.sortOrder,
      topicName: t.topicName,
      level: t.level,
      durationMinutes: t.durationMinutes,
      plannedMinutes: t.plannedMinutes,
      isRevision: t.isRevision,
      reasonText: t.reasonText,
      status: t.status,
      completedAt: t.completedAt,
      skippedAt: t.skippedAt,
      history: t.history ?? [],
    })),
    liveProgress: {
      todayIst,
      todayTasks: todayTasks.map((t) => ({
        id: t.id,
        dayIndex: t.dayIndex,
        dateIst: t.dateIst,
        topicName: t.topicName,
        level: t.level,
        durationMinutes: t.durationMinutes,
        isRevision: t.isRevision,
        reasonText: t.reasonText,
        status: t.status,
      })),
      dailyPlannedVsCompleted: dailyBreakdown,
      topicCompletion: perTopic,
      overallCompletionPercentage,
    },
    report: {
      weekStartDate: checkIn.weekStartDate,
      weekEndDate: checkIn.weekEndDate,
      overall: {
        plannedMinutes: overallPlannedMinutes,
        completedMinutes: overallCompletedMinutes,
        skippedMinutes: overallSkippedMinutes,
        pendingMinutes: overallPendingMinutes,
        totalTaskCount: tasks.length,
        completedTaskCount,
        skippedCount: skippedTaskCount,
        pendingTaskCount,
        completionPercentage: overallCompletionPercentage,
      },
      perTopic,
      dailyBreakdown,
    },
  };
}

async function computePublishedResultStatsByStudent(
  prisma: PrismaClient,
  studentIds: string[],
): Promise<Map<string, { averagePercentage: number; publishedResultCount: number }>> {
  const result = new Map<string, { averagePercentage: number; publishedResultCount: number }>();
  for (const id of studentIds) {
    result.set(id, { averagePercentage: 0, publishedResultCount: 0 });
  }
  if (studentIds.length === 0) return result;

  const attempts = await prisma.assessmentAttempt.findMany({
    where: {
      studentUserId: { in: studentIds },
      status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] },
      maxMarks: { gt: 0 },
      assessment: {
        resultsPublished: true,
      },
    },
    orderBy: [{ assessmentId: 'asc' }, { attemptNumber: 'desc' }],
    select: {
      studentUserId: true,
      assessmentId: true,
      attemptNumber: true,
      totalMarks: true,
      maxMarks: true,
    },
  });

  const latestPerAssessment = new Map<string, { studentUserId: string; pct: number }>();
  for (const att of attempts) {
    const key = `${att.studentUserId}:${att.assessmentId}`;
    if (!latestPerAssessment.has(key) && att.maxMarks > 0) {
      const pct = (att.totalMarks / att.maxMarks) * 100;
      latestPerAssessment.set(key, { studentUserId: att.studentUserId, pct });
    }
  }

  const sums = new Map<string, { sum: number; count: number }>();
  for (const { studentUserId, pct } of latestPerAssessment.values()) {
    const cur = sums.get(studentUserId) ?? { sum: 0, count: 0 };
    cur.sum += pct;
    cur.count += 1;
    sums.set(studentUserId, cur);
  }

  for (const [studentUserId, { sum, count }] of sums.entries()) {
    const avg = count > 0 ? Math.round((sum / count) * 100) / 100 : 0;
    result.set(studentUserId, {
      averagePercentage: avg,
      publishedResultCount: count,
    });
  }

  return result;
}

export function rankerRoutes({ prisma }: AppDeps): RouteDef[] {
  return [
    {
      method: 'get',
      path: '/student/planner/weeks',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        await requireActiveRankerStudent(prisma, user.id);

        const todayIst = getIstDateString();
        const currentWeekStartDate = getMondayOfIstWeek(todayIst);
        const currentWeekEndDate = addDaysYmd(currentWeekStartDate, 6);

        const checkIns = await prisma.rankerWeeklyCheckIn.findMany({
          where: { studentUserId: user.id },
          orderBy: { weekStartDate: 'desc' },
          select: {
            id: true,
            weekStartDate: true,
            weekEndDate: true,
            goalText: true,
            nextTestDate: true,
            createdAt: true,
          },
        });

        sendOk(res, {
          todayIst,
          currentWeekStartDate,
          currentWeekEndDate,
          weeks: checkIns,
        });
      },
    },

    {
      method: 'post',
      path: '/student/planner/check-ins',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        await requireActiveRankerStudent(prisma, user.id);

        const body = createCheckInSchema.parse(req.body);
        const todayIst =
          typeof req.query.todayIst === 'string' && ymdRegex.test(req.query.todayIst)
            ? req.query.todayIst
            : getIstDateString();
        const rawWeekDate = body.weekStartDate ?? todayIst;
        const weekStartDate = getMondayOfIstWeek(rawWeekDate);
        const weekEndDate = addDaysYmd(weekStartDate, 6);

        const existing = await prisma.rankerWeeklyCheckIn.findUnique({
          where: {
            studentUserId_weekStartDate: {
              studentUserId: user.id,
              weekStartDate,
            },
          },
          select: { id: true },
        });
        if (existing) {
          throw conflict(
            ErrorCode.CHECKIN_ALREADY_EXISTS,
            `A weekly check-in already exists for the week starting ${weekStartDate}.`,
          );
        }

        const dailyHours: [number, number, number, number, number, number, number] = [
          body.monHours,
          body.tueHours,
          body.wedHours,
          body.thuHours,
          body.friHours,
          body.satHours,
          body.sunHours,
        ];

        const actor = actorOf(req);
        const ctx = auditContext(req);

        const created = await prisma.$transaction(async (tx) => {
          const checkIn = await tx.rankerWeeklyCheckIn.create({
            data: {
              studentUserId: user.id,
              weekStartDate,
              weekEndDate,
              monHours: body.monHours,
              tueHours: body.tueHours,
              wedHours: body.wedHours,
              thuHours: body.thuHours,
              friHours: body.friHours,
              satHours: body.satHours,
              sunHours: body.sunHours,
              goalText: body.goalText ?? null,
              nextTestDate: body.nextTestDate ?? null,
            },
          });

          const createdTopics = [];
          for (let i = 0; i < body.topics.length; i++) {
            const top = body.topics[i]!;
            const tRow = await tx.rankerCheckInTopic.create({
              data: {
                checkInId: checkIn.id,
                sortOrder: i + 1,
                topicName: top.topicName,
                level: top.level,
                note: top.note ?? null,
              },
            });
            createdTopics.push(tRow);
          }

          const generatedTasks = generateDeterministicWeeklyPlan({
            weekStartDate,
            dailyHours,
            todayIst,
            topics: createdTopics.map((t) => ({
              id: t.id,
              sortOrder: t.sortOrder,
              topicName: t.topicName,
              level: t.level,
              note: t.note,
            })),
          });

          const createdTasks: TaskRowForCalc[] = [];
          for (const gTask of generatedTasks) {
            const taskRow = await tx.rankerPlanTask.create({
              data: {
                checkInId: checkIn.id,
                topicId: gTask.topicId,
                studentUserId: user.id,
                dayIndex: gTask.dayIndex,
                dateIst: gTask.dateIst,
                sortOrder: gTask.sortOrder,
                topicName: gTask.topicName,
                level: gTask.level,
                durationMinutes: gTask.durationMinutes,
                plannedMinutes: gTask.plannedMinutes,
                isRevision: gTask.isRevision,
                reasonText: gTask.reasonText,
                status: 'PENDING',
              },
            });
            const histRow = await tx.rankerTaskHistory.create({
              data: {
                taskId: taskRow.id,
                action: 'CREATED',
                fromStatus: null,
                toStatus: 'PENDING',
                fromDayIndex: null,
                toDayIndex: taskRow.dayIndex,
                fromDurationMinutes: null,
                toDurationMinutes: taskRow.durationMinutes,
                fromTopicName: null,
                toTopicName: taskRow.topicName,
              },
            });
            createdTasks.push({
              ...taskRow,
              history: [histRow],
            });
          }

          await writeAudit(
            {
              actor,
              action: AuditAction.RANKER_CHECKIN_SUBMITTED,
              entityType: 'RankerWeeklyCheckIn',
              entityId: checkIn.id,
              after: {
                weekStartDate,
                weekEndDate,
                dailyHours,
                topicCount: createdTopics.length,
                generatedTaskCount: createdTasks.length,
              },
              context: ctx,
            },
            tx,
          );

          return { checkIn, createdTopics, createdTasks };
        });

        sendOk(
          res,
          buildWeeklyReportAndLiveProgress({
            checkIn: created.checkIn,
            topics: created.createdTopics,
            tasks: created.createdTasks,
            todayIst,
          }),
          { status: 201, message: 'Weekly check-in submitted and plan generated.' },
        );
      },
    },

    {
      method: 'get',
      path: '/student/planner/weeks/:weekStartDate',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        await requireActiveRankerStudent(prisma, user.id);

        const { weekStartDate: rawDate } = weekParamSchema.parse(req.params);
        const weekStartDate = getMondayOfIstWeek(rawDate);
        const todayIst = getIstDateString();

        const checkIn = await prisma.rankerWeeklyCheckIn.findUnique({
          where: {
            studentUserId_weekStartDate: {
              studentUserId: user.id,
              weekStartDate,
            },
          },
          include: {
            topics: {
              orderBy: { sortOrder: 'asc' },
            },
            tasks: {
              orderBy: [{ dayIndex: 'asc' }, { sortOrder: 'asc' }],
              include: {
                history: {
                  orderBy: { createdAt: 'asc' },
                },
              },
            },
          },
        });

        if (!checkIn) {
          throw notFound(`No weekly check-in found for week starting ${weekStartDate}.`);
        }

        sendOk(
          res,
          buildWeeklyReportAndLiveProgress({
            checkIn,
            topics: checkIn.topics,
            tasks: checkIn.tasks,
            todayIst,
          }),
        );
      },
    },

    {
      method: 'patch',
      path: '/student/planner/tasks/:id',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        await requireActiveRankerStudent(prisma, user.id);

        const id = idParam(req.params.id, 'Planner task not found.');
        const body = updateTaskSchema.parse(req.body);

        const task = await prisma.rankerPlanTask.findUnique({
          where: { id },
          include: {
            checkIn: true,
          },
        });
        if (!task || task.studentUserId !== user.id) {
          throw notFound('Planner task not found.');
        }

        const nextStatus = body.status ?? task.status;
        const nextDayIndex = body.dayIndex ?? task.dayIndex;
        const nextDurationMinutes = body.durationMinutes ?? task.durationMinutes;
        const nextTopicName = body.topicName ?? task.topicName;
        const nextDateIst = addDaysYmd(task.checkIn.weekStartDate, nextDayIndex);
        const todayIst =
          typeof req.query.todayIst === 'string' && ymdRegex.test(req.query.todayIst)
            ? req.query.todayIst
            : getIstDateString();

        if (nextDayIndex !== task.dayIndex && nextDateIst < todayIst) {
          throw badRequest(
            ErrorCode.PAST_DAY_RESCHEDULE_NOT_ALLOWED,
            `Cannot reschedule a task to a past day (${DAY_LABELS[nextDayIndex]}, ${nextDateIst}).`,
          );
        }

        const otherTasksOnTargetDay = await prisma.rankerPlanTask.findMany({
          where: {
            checkInId: task.checkInId,
            dayIndex: nextDayIndex,
            id: { not: task.id },
          },
          select: { durationMinutes: true },
        });
        const existingDayMinutes = otherTasksOnTargetDay.reduce(
          (sum, t) => sum + t.durationMinutes,
          0,
        );
        if (existingDayMinutes + nextDurationMinutes > 16 * 60) {
          throw badRequest(
            ErrorCode.DAY_LIMIT_EXCEEDED,
            `Total study time on ${DAY_LABELS[nextDayIndex]} cannot exceed 16 hours (960 minutes).`,
          );
        }

        const actions: string[] = [];
        if (nextStatus !== task.status) actions.push(`STATUS_${nextStatus}`);
        if (nextDayIndex !== task.dayIndex) actions.push('RESCHEDULED');
        if (nextDurationMinutes !== task.durationMinutes) actions.push('DURATION_EDITED');
        if (nextTopicName !== task.topicName) actions.push('TOPIC_EDITED');
        const actionLabel = actions.length > 0 ? actions.join(',') : 'UPDATED';

        const now = new Date();
        const completedAt =
          nextStatus === 'COMPLETED'
            ? task.status === 'COMPLETED' && task.completedAt
              ? task.completedAt
              : now
            : null;
        const skippedAt =
          nextStatus === 'SKIPPED'
            ? task.status === 'SKIPPED' && task.skippedAt
              ? task.skippedAt
              : now
            : null;

        let nextSortOrder = task.sortOrder;
        if (nextDayIndex !== task.dayIndex) {
          const maxSort = await prisma.rankerPlanTask.aggregate({
            where: {
              checkInId: task.checkInId,
              dayIndex: nextDayIndex,
            },
            _max: { sortOrder: true },
          });
          nextSortOrder = (maxSort._max.sortOrder ?? 0) + 1;
        }

        const actor = actorOf(req);
        const ctx = auditContext(req);

        const updatedTask = await prisma.$transaction(async (tx) => {
          const updated = await tx.rankerPlanTask.update({
            where: { id: task.id },
            data: {
              status: nextStatus,
              dayIndex: nextDayIndex,
              dateIst: nextDateIst,
              sortOrder: nextSortOrder,
              durationMinutes: nextDurationMinutes,
              topicName: nextTopicName,
              completedAt,
              skippedAt,
            },
          });

          await tx.rankerTaskHistory.create({
            data: {
              taskId: task.id,
              action: actionLabel.slice(0, 48),
              fromStatus: task.status,
              toStatus: nextStatus,
              fromDayIndex: task.dayIndex,
              toDayIndex: nextDayIndex,
              fromDurationMinutes: task.durationMinutes,
              toDurationMinutes: nextDurationMinutes,
              fromTopicName: task.topicName,
              toTopicName: nextTopicName,
            },
          });

          await writeAudit(
            {
              actor,
              action: AuditAction.RANKER_TASK_UPDATED,
              entityType: 'RankerPlanTask',
              entityId: task.id,
              before: {
                status: task.status,
                dayIndex: task.dayIndex,
                durationMinutes: task.durationMinutes,
                topicName: task.topicName,
              },
              after: {
                status: updated.status,
                dayIndex: updated.dayIndex,
                durationMinutes: updated.durationMinutes,
                topicName: updated.topicName,
              },
              context: ctx,
            },
            tx,
          );

          return tx.rankerPlanTask.findUniqueOrThrow({
            where: { id: task.id },
            include: {
              history: {
                orderBy: { createdAt: 'asc' },
              },
            },
          });
        });

        sendOk(res, {
          task: {
            id: updatedTask.id,
            topicId: updatedTask.topicId,
            dayIndex: updatedTask.dayIndex,
            dayLabel: DAY_LABELS[updatedTask.dayIndex] ?? 'Monday',
            dateIst: updatedTask.dateIst,
            sortOrder: updatedTask.sortOrder,
            topicName: updatedTask.topicName,
            level: updatedTask.level,
            durationMinutes: updatedTask.durationMinutes,
            plannedMinutes: updatedTask.plannedMinutes,
            isRevision: updatedTask.isRevision,
            reasonText: updatedTask.reasonText,
            status: updatedTask.status,
            completedAt: updatedTask.completedAt,
            skippedAt: updatedTask.skippedAt,
            history: updatedTask.history,
          },
        });
      },
    },

    {
      method: 'get',
      path: '/ranker/students/:studentUserId/weeks',
      access: REPORT_VIEWERS,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const studentUserId = studentIdParam(req.params.studentUserId);

        await assertReportReadAccess(prisma, user, studentUserId);

        const student = await prisma.user.findFirst({
          where: { id: studentUserId, role: 'STUDENT' },
          select: { id: true, name: true, loginId: true },
        });
        if (!student) {
          throw notFound('Student not found.');
        }

        const weeks = await prisma.rankerWeeklyCheckIn.findMany({
          where: { studentUserId },
          orderBy: { weekStartDate: 'desc' },
          select: {
            id: true,
            weekStartDate: true,
            weekEndDate: true,
            goalText: true,
            nextTestDate: true,
            createdAt: true,
          },
        });

        sendOk(res, {
          student,
          weeks,
        });
      },
    },

    {
      method: 'get',
      path: '/ranker/students/:studentUserId/report',
      access: REPORT_VIEWERS,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const studentUserId = studentIdParam(req.params.studentUserId);
        const { weekStartDate: rawWeek } = studentReportQuerySchema.parse(req.query);

        await assertReportReadAccess(prisma, user, studentUserId);

        const student = await prisma.user.findFirst({
          where: { id: studentUserId, role: 'STUDENT' },
          select: { id: true, name: true, loginId: true },
        });
        if (!student) {
          throw notFound('Student not found.');
        }

        const checkIn = rawWeek
          ? await prisma.rankerWeeklyCheckIn.findUnique({
              where: {
                studentUserId_weekStartDate: {
                  studentUserId,
                  weekStartDate: getMondayOfIstWeek(rawWeek),
                },
              },
              include: {
                topics: { orderBy: { sortOrder: 'asc' } },
                tasks: {
                  orderBy: [{ dayIndex: 'asc' }, { sortOrder: 'asc' }],
                  include: { history: { orderBy: { createdAt: 'asc' } } },
                },
              },
            })
          : await prisma.rankerWeeklyCheckIn.findFirst({
              where: { studentUserId },
              orderBy: { weekStartDate: 'desc' },
              include: {
                topics: { orderBy: { sortOrder: 'asc' } },
                tasks: {
                  orderBy: [{ dayIndex: 'asc' }, { sortOrder: 'asc' }],
                  include: { history: { orderBy: { createdAt: 'asc' } } },
                },
              },
            });

        if (!checkIn) {
          throw notFound('No weekly check-in found for this student.');
        }

        const todayIst = getIstDateString();
        const built = buildWeeklyReportAndLiveProgress({
          checkIn,
          topics: checkIn.topics,
          tasks: checkIn.tasks,
          todayIst,
        });

        sendOk(res, {
          student,
          ...built,
        });
      },
    },

    {
      method: 'get',
      path: '/ranker/candidates',
      access: STAFF_ADMIN_OR_TEACHER,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const { batchId } = candidatesQuerySchema.parse(req.query);

        let teacherBatchIds: string[] | null = null;
        if (user.role === 'TEACHER') {
          const assigned = await prisma.batchTeacher.findMany({
            where: { teacherUserId: user.id },
            select: { batchId: true },
          });
          teacherBatchIds = assigned.map((a) => a.batchId);

          if (batchId && !teacherBatchIds.includes(batchId)) {
            throw forbidden('Teachers can view Ranker candidates only for their assigned batches.');
          }
        }

        const studentWhere: Record<string, unknown> = {
          role: 'STUDENT',
          status: 'ACTIVE',
        };

        if (batchId) {
          studentWhere.enrolments = {
            some: {
              batchId,
              status: 'ACTIVE',
            },
          };
        } else if (teacherBatchIds !== null) {
          studentWhere.enrolments = {
            some: {
              batchId: { in: teacherBatchIds },
              status: 'ACTIVE',
            },
          };
        }

        const students = await prisma.user.findMany({
          where: studentWhere,
          select: {
            id: true,
            name: true,
            loginId: true,
            enrolments: {
              where: { status: 'ACTIVE' },
              select: {
                batch: {
                  select: {
                    id: true,
                    name: true,
                    code: true,
                    type: true,
                    examTrack: true,
                  },
                },
              },
            },
            rankerRecsForStudent:
              user.role === 'ADMIN'
                ? {
                    orderBy: { createdAt: 'desc' },
                    select: {
                      id: true,
                      status: true,
                      note: true,
                      decisionNote: true,
                      createdAt: true,
                      teacher: { select: { id: true, name: true, loginId: true } },
                    },
                  }
                : {
                    where: { teacherUserId: user.id },
                    orderBy: { createdAt: 'desc' },
                    select: {
                      id: true,
                      status: true,
                      note: true,
                      decisionNote: true,
                      createdAt: true,
                      teacher: { select: { id: true, name: true, loginId: true } },
                    },
                  },
          },
        });

        const studentIds = students.map((s) => s.id);
        const statsByStudent = await computePublishedResultStatsByStudent(prisma, studentIds);

        const candidates = students
          .map((s) => {
            const stats = statsByStudent.get(s.id) ?? {
              averagePercentage: 0,
              publishedResultCount: 0,
            };
            const activeBatches = s.enrolments.map((e) => e.batch);
            const isInRankerBatch = activeBatches.some((b) => b.type === 'RANKER');

            return {
              studentUserId: s.id,
              studentName: s.name,
              studentLoginId: s.loginId,
              averagePercentage: stats.averagePercentage,
              publishedResultCount: stats.publishedResultCount,
              isInRankerBatch,
              batches: activeBatches,
              recommendations: s.rankerRecsForStudent,
            };
          })
          .sort(
            (a, b) =>
              b.averagePercentage - a.averagePercentage ||
              b.publishedResultCount - a.publishedResultCount ||
              a.studentName.localeCompare(b.studentName),
          );

        sendOk(res, { candidates });
      },
    },

    {
      method: 'post',
      path: '/teacher/ranker/recommendations',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const body = createRecommendationSchema.parse(req.body);

        const sharedEnrolment = await prisma.enrolment.findFirst({
          where: {
            studentUserId: body.studentUserId,
            status: 'ACTIVE',
            ...(body.batchId ? { batchId: body.batchId } : {}),
            batch: {
              batchTeachers: {
                some: { teacherUserId: user.id },
              },
            },
          },
          select: {
            batchId: true,
            student: { select: { id: true, name: true, loginId: true } },
          },
        });

        if (!sharedEnrolment) {
          throw forbidden('You can recommend only students enrolled in batches assigned to you.');
        }

        const statsMap = await computePublishedResultStatsByStudent(prisma, [body.studentUserId]);
        const stats = statsMap.get(body.studentUserId) ?? {
          averagePercentage: 0,
          publishedResultCount: 0,
        };

        const actor = actorOf(req);
        const ctx = auditContext(req);

        const recommendation = await prisma.$transaction(async (tx) => {
          const rec = await tx.rankerRecommendation.create({
            data: {
              studentUserId: body.studentUserId,
              teacherUserId: user.id,
              batchId: body.batchId ?? sharedEnrolment.batchId,
              note: body.note,
              averagePercentage: stats.averagePercentage,
              publishedResultCount: stats.publishedResultCount,
              status: 'PENDING',
            },
            include: {
              student: { select: { id: true, name: true, loginId: true } },
              teacher: { select: { id: true, name: true, loginId: true } },
              batch: { select: { id: true, name: true, code: true, type: true } },
            },
          });

          await writeAudit(
            {
              actor,
              action: AuditAction.RANKER_RECOMMENDATION_CREATED,
              entityType: 'RankerRecommendation',
              entityId: rec.id,
              after: {
                studentUserId: rec.studentUserId,
                teacherUserId: rec.teacherUserId,
                batchId: rec.batchId,
                note: rec.note,
                averagePercentage: rec.averagePercentage,
                publishedResultCount: rec.publishedResultCount,
                status: rec.status,
              },
              context: ctx,
            },
            tx,
          );

          return rec;
        });

        sendOk(
          res,
          { recommendation },
          { status: 201, message: 'Recommendation submitted for Admin review.' },
        );
      },
    },

    {
      method: 'get',
      path: '/ranker/recommendations',
      access: STAFF_ADMIN_OR_TEACHER,
      handler: async (req, res) => {
        const { user } = authOf(req);

        const recommendations = await prisma.rankerRecommendation.findMany({
          where: user.role === 'TEACHER' ? { teacherUserId: user.id } : {},
          orderBy: { createdAt: 'desc' },
          include: {
            student: { select: { id: true, name: true, loginId: true } },
            teacher: { select: { id: true, name: true, loginId: true } },
            batch: { select: { id: true, name: true, code: true, type: true } },
            decidedBy: { select: { id: true, name: true, loginId: true } },
          },
        });

        const studentIds = Array.from(new Set(recommendations.map((r) => r.studentUserId)));
        const liveStats = await computePublishedResultStatsByStudent(prisma, studentIds);

        sendOk(res, {
          recommendations: recommendations.map((r) => {
            const live = liveStats.get(r.studentUserId);
            return {
              ...r,
              currentAveragePercentage: live?.averagePercentage ?? r.averagePercentage,
              currentPublishedResultCount: live?.publishedResultCount ?? r.publishedResultCount,
            };
          }),
        });
      },
    },

    {
      method: 'patch',
      path: '/admin/ranker/recommendations/:id/decision',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const id = idParam(req.params.id, 'Recommendation not found.');
        const body = decideRecommendationSchema.parse(req.body);

        const existing = await prisma.rankerRecommendation.findUnique({
          where: { id },
        });
        if (!existing) {
          throw notFound('Recommendation not found.');
        }

        const actor = actorOf(req);
        const ctx = auditContext(req);

        const updated = await prisma.$transaction(async (tx) => {
          const rec = await tx.rankerRecommendation.update({
            where: { id },
            data: {
              status: body.status as RecommendationStatus,
              decidedByUserId: user.id,
              decidedAt: new Date(),
              decisionNote: body.decisionNote ?? null,
            },
            include: {
              student: { select: { id: true, name: true, loginId: true } },
              teacher: { select: { id: true, name: true, loginId: true } },
              batch: { select: { id: true, name: true, code: true, type: true } },
              decidedBy: { select: { id: true, name: true, loginId: true } },
            },
          });

          await writeAudit(
            {
              actor,
              action: AuditAction.RANKER_RECOMMENDATION_DECIDED,
              entityType: 'RankerRecommendation',
              entityId: rec.id,
              before: {
                status: existing.status,
                decisionNote: existing.decisionNote,
              },
              after: {
                status: rec.status,
                decisionNote: rec.decisionNote,
                decidedByUserId: user.id,
              },
              reason: body.decisionNote ?? undefined,
              context: ctx,
            },
            tx,
          );

          return rec;
        });

        sendOk(res, { recommendation: updated });
      },
    },
  ];
}
