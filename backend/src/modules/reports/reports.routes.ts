import type { PaymentMethod, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { buildCsv } from '../../lib/csv.js';
import { ErrorCode, badRequest } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { getIstDateString } from '../../lib/time.js';
import { AuditAction, writeAudit } from '../audit/audit.service.js';
import { deriveInstalmentStatus } from '../fees/fees.calc.js';

const ADMIN_ONLY = access(['ADMIN']);
const ADMIN_OR_MANAGER = access(['ADMIN', 'MANAGER']);

const ymdRegex = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const dateRangeQuerySchema = z
  .object({
    from: z.string().trim().regex(ymdRegex, 'from must be YYYY-MM-DD in IST.').optional(),
    to: z.string().trim().regex(ymdRegex, 'to must be YYYY-MM-DD in IST.').optional(),
    todayIst: z.string().trim().regex(ymdRegex).optional(),
  })
  .strict();

/**
 * Returns default current-month date range `[from, to]` in `Asia/Kolkata` IST (`YYYY-MM-DD`).
 */
export function resolveIstReportRange(query: {
  from?: string;
  to?: string;
  todayIst?: string;
}): { from: string; to: string; todayIst: string; startUtc: Date; endUtc: Date } {
  const todayIst = query.todayIst ?? getIstDateString();
  const [yStr, mStr] = todayIst.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const defaultFrom = `${yStr}-${mStr}-01`;
  const defaultTo = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;

  const from = query.from ?? defaultFrom;
  const to = query.to ?? defaultTo;

  if (from > to) {
    throw badRequest(
      ErrorCode.VALIDATION_ERROR,
      '`from` date cannot be after `to` date.',
    );
  }

  return {
    from,
    to,
    todayIst,
    startUtc: istYmdToUtcBound(from, false),
    endUtc: istYmdToUtcBound(to, true),
  };
}

function istYmdToUtcBound(ymd: string, endOfDay: boolean): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  const utcMidnight = Date.UTC(y!, m! - 1, d!, 0, 0, 0, 0);
  const istStartUtc = utcMidnight - 330 * 60_000;
  return new Date(endOfDay ? istStartUtc + 24 * 60 * 60_000 - 1 : istStartUtc);
}

const METHODS: PaymentMethod[] = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE'];

async function buildFeeCollectionReport(
  prisma: PrismaClient,
  range: { from: string; to: string; todayIst: string },
) {
  // 1. Payments dated within [from, to] in IST (paymentDate is stored as YYYY-MM-DD in IST)
  // Net of reversals: a payment that has been reversed (`reversalEntry !== null`) is excluded from net collection.
  // Also list all ledger entries in the range so the table shows full real DB data.
  const paymentsInRange = await prisma.feeLedgerEntry.findMany({
    where: {
      kind: 'PAYMENT',
      paymentDate: {
        gte: range.from,
        lte: range.to,
      },
    },
    include: {
      reversalEntry: { select: { id: true, amountPaise: true, createdAt: true, reversalReason: true } },
      receipt: { select: { id: true, receiptNumber: true, status: true } },
      feeAccount: {
        select: {
          id: true,
          student: { select: { id: true, loginId: true, name: true } },
          course: { select: { id: true, title: true } },
        },
      },
    },
    orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
  });

  const byMethod: Record<
    PaymentMethod,
    {
      method: PaymentMethod;
      grossPaise: number;
      reversedPaise: number;
      netCollectedPaise: number;
      activePaymentCount: number;
      reversedPaymentCount: number;
    }
  > = {
    CASH: {
      method: 'CASH',
      grossPaise: 0,
      reversedPaise: 0,
      netCollectedPaise: 0,
      activePaymentCount: 0,
      reversedPaymentCount: 0,
    },
    UPI: {
      method: 'UPI',
      grossPaise: 0,
      reversedPaise: 0,
      netCollectedPaise: 0,
      activePaymentCount: 0,
      reversedPaymentCount: 0,
    },
    BANK_TRANSFER: {
      method: 'BANK_TRANSFER',
      grossPaise: 0,
      reversedPaise: 0,
      netCollectedPaise: 0,
      activePaymentCount: 0,
      reversedPaymentCount: 0,
    },
    CHEQUE: {
      method: 'CHEQUE',
      grossPaise: 0,
      reversedPaise: 0,
      netCollectedPaise: 0,
      activePaymentCount: 0,
      reversedPaymentCount: 0,
    },
  };

  let totalGrossPaise = 0;
  let totalReversedPaise = 0;
  let totalNetCollectedPaise = 0;
  let activePaymentCount = 0;
  let reversedPaymentCount = 0;

  for (const p of paymentsInRange) {
    const bucket = byMethod[p.method];
    bucket.grossPaise += p.amountPaise;
    totalGrossPaise += p.amountPaise;
    if (p.reversalEntry) {
      bucket.reversedPaise += p.amountPaise;
      bucket.reversedPaymentCount += 1;
      totalReversedPaise += p.amountPaise;
      reversedPaymentCount += 1;
    } else {
      bucket.netCollectedPaise += p.amountPaise;
      bucket.activePaymentCount += 1;
      totalNetCollectedPaise += p.amountPaise;
      activePaymentCount += 1;
    }
  }

  // 2. Total outstanding across ALL fee accounts (computed from ledger: totalFeePaise - payments + reversals)
  // and number & amount of overdue instalments (as of todayIst)
  const allAccounts = await prisma.feeAccount.findMany({
    include: {
      ledgerEntries: {
        select: { kind: true, amountPaise: true },
      },
      instalments: {
        include: {
          allocations: { select: { allocatedPaise: true } },
        },
      },
    },
  });

  let totalFeeAcrossAccountsPaise = 0;
  let totalPaidAcrossAccountsPaise = 0;
  let totalOutstandingPaise = 0;
  let overdueInstalmentCount = 0;
  let overdueInstalmentAmountPaise = 0;

  for (const acc of allAccounts) {
    let paidPaise = 0;
    for (const entry of acc.ledgerEntries) {
      if (entry.kind === 'PAYMENT') paidPaise += entry.amountPaise;
      else if (entry.kind === 'REVERSAL') paidPaise -= entry.amountPaise;
    }
    const outstanding = Math.max(0, acc.totalFeePaise - paidPaise);
    totalFeeAcrossAccountsPaise += acc.totalFeePaise;
    totalPaidAcrossAccountsPaise += paidPaise;
    totalOutstandingPaise += outstanding;

    for (const inst of acc.instalments) {
      const instPaid = inst.allocations.reduce((s, a) => s + a.allocatedPaise, 0);
      const instUnpaid = Math.max(0, inst.amountPaise - instPaid);
      const status = deriveInstalmentStatus({
        amountPaise: inst.amountPaise,
        paidPaise: instPaid,
        dueDate: inst.dueDate,
        todayIst: range.todayIst,
      });
      if (status === 'OVERDUE' && instUnpaid > 0) {
        overdueInstalmentCount += 1;
        overdueInstalmentAmountPaise += instUnpaid;
      }
    }
  }

  return {
    range: {
      from: range.from,
      to: range.to,
      todayIst: range.todayIst,
    },
    summary: {
      totalGrossPaise,
      totalReversedPaise,
      totalNetCollectedPaise,
      activePaymentCount,
      reversedPaymentCount,
      totalAccountCount: allAccounts.length,
      totalFeeAcrossAccountsPaise,
      totalPaidAcrossAccountsPaise,
      totalOutstandingPaise,
      overdueInstalmentCount,
      overdueInstalmentAmountPaise,
    },
    byMethod: METHODS.map((m) => byMethod[m]),
    payments: paymentsInRange.map((p) => ({
      id: p.id,
      paymentDate: p.paymentDate,
      method: p.method,
      amountPaise: p.amountPaise,
      isReversed: Boolean(p.reversalEntry),
      reversalReason: p.reversalEntry?.reversalReason ?? null,
      netAmountPaise: p.reversalEntry ? 0 : p.amountPaise,
      reference: p.reference,
      receiptNumber: p.receipt?.receiptNumber ?? null,
      receiptStatus: p.receipt?.status ?? null,
      studentName: p.feeAccount.student.name,
      studentLoginId: p.feeAccount.student.loginId,
      courseTitle: p.feeAccount.course.title,
      actorName: p.actorName,
      actorLoginId: p.actorLoginId,
      actorRole: p.actorRole,
    })),
  };
}

export function reportRoutes({ prisma }: AppDeps): RouteDef[] {
  return [
    // =========================================================================
    // 1. FEE COLLECTION REPORT (Admin AND Manager — D-35a)
    // =========================================================================
    {
      method: 'get',
      path: '/reports/fees',
      access: ADMIN_OR_MANAGER,
      handler: async (req, res) => {
        const q = dateRangeQuerySchema.parse(req.query);
        const range = resolveIstReportRange(q);
        const report = await buildFeeCollectionReport(prisma, range);
        sendOk(res, report);
      },
    },

    {
      method: 'get',
      path: '/reports/fees.csv',
      access: ADMIN_OR_MANAGER,
      handler: async (req, res) => {
        const q = dateRangeQuerySchema.parse(req.query);
        const range = resolveIstReportRange(q);
        const report = await buildFeeCollectionReport(prisma, range);

        await writeAudit(
          {
            actor: actorOf(req),
            action: AuditAction.FEE_REPORT_EXPORTED,
            entityType: 'FeeReport',
            after: {
              from: range.from,
              to: range.to,
              rowCount: report.payments.length,
              totalNetCollectedPaise: report.summary.totalNetCollectedPaise,
            },
            context: auditContext(req),
          },
          prisma,
        );

        const headers = [
          'Payment Date (IST)',
          'Receipt Number',
          'Receipt Status',
          'Student ID',
          'Student Name',
          'Course',
          'Method',
          'Gross Amount (Paise)',
          'Reversed',
          'Net Collected (Paise)',
          'Reference',
          'Received By',
          'Role',
        ];

        const rows = report.payments.map((p) => [
          p.paymentDate,
          p.receiptNumber ?? '',
          p.receiptStatus ?? '',
          p.studentLoginId,
          p.studentName,
          p.courseTitle,
          p.method,
          p.amountPaise,
          p.isReversed ? 'YES' : 'NO',
          p.netAmountPaise,
          p.reference ?? '',
          `${p.actorName} (${p.actorLoginId})`,
          p.actorRole,
        ]);

        const csv = buildCsv(headers, rows);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="fee-collection-${range.from}-to-${range.to}.csv"`,
        );
        res.status(200).send(csv);
      },
    },

    // =========================================================================
    // 2. ATTENDANCE REPORT PER BATCH (Admin ONLY — D-35b)
    // Uses exact Phase 5A formula: Math.round(((presentCount + lateCount) / totalMarkedRecords) * 100)
    // =========================================================================
    {
      method: 'get',
      path: '/admin/reports/attendance',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = dateRangeQuerySchema.parse(req.query);
        const range = resolveIstReportRange(q);

        const batches = await prisma.batch.findMany({
          where: { status: { not: 'ARCHIVED' } },
          orderBy: [{ name: 'asc' }],
          select: {
            id: true,
            name: true,
            code: true,
            type: true,
            examTrack: true,
            status: true,
          },
        });

        const classesInRange = await prisma.classSession.findMany({
          where: {
            batchId: { in: batches.map((b) => b.id) },
            scheduledStart: {
              gte: range.startUtc,
              lte: range.endUtc,
            },
          },
          select: {
            id: true,
            batchId: true,
            attendanceRecords: {
              select: { status: true },
            },
          },
        });

        const byBatch = new Map<
          string,
          {
            classSessionCount: number;
            markedClassCount: number;
            totalMarkedRecords: number;
            presentCount: number;
            lateCount: number;
            excusedCount: number;
            absentCount: number;
          }
        >();

        for (const b of batches) {
          byBatch.set(b.id, {
            classSessionCount: 0,
            markedClassCount: 0,
            totalMarkedRecords: 0,
            presentCount: 0,
            lateCount: 0,
            excusedCount: 0,
            absentCount: 0,
          });
        }

        for (const cls of classesInRange) {
          const entry = byBatch.get(cls.batchId);
          if (!entry) continue;
          entry.classSessionCount += 1;
          if (cls.attendanceRecords.length > 0) {
            entry.markedClassCount += 1;
          }
          for (const rec of cls.attendanceRecords) {
            entry.totalMarkedRecords += 1;
            if (rec.status === 'PRESENT') entry.presentCount += 1;
            else if (rec.status === 'LATE') entry.lateCount += 1;
            else if (rec.status === 'EXCUSED') entry.excusedCount += 1;
            else if (rec.status === 'ABSENT') entry.absentCount += 1;
          }
        }

        const batchRows = batches.map((b) => {
          const stats = byBatch.get(b.id)!;
          // Exact Phase 5A attendance percentage formula:
          // Math.round(((presentCount + lateCount) / totalMarkedRecords) * 100), or null when totalMarkedRecords === 0
          const attendancePercentage =
            stats.totalMarkedRecords > 0
              ? Math.round(
                  ((stats.presentCount + stats.lateCount) / stats.totalMarkedRecords) * 100,
                )
              : null;

          return {
            batchId: b.id,
            batchName: b.name,
            batchCode: b.code,
            batchType: b.type,
            examTrack: b.examTrack,
            batchStatus: b.status,
            ...stats,
            attendancePercentage,
          };
        });

        sendOk(res, {
          range: { from: range.from, to: range.to },
          formula: 'Math.round(((presentCount + lateCount) / totalMarkedRecords) * 100)',
          batches: batchRows,
        });
      },
    },

    // =========================================================================
    // 3. TESTS & ASSESSMENTS REPORT PER BATCH (Admin ONLY — D-35c)
    // =========================================================================
    {
      method: 'get',
      path: '/admin/reports/tests',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = dateRangeQuerySchema.parse(req.query);
        const range = resolveIstReportRange(q);

        const batches = await prisma.batch.findMany({
          where: { status: { not: 'ARCHIVED' } },
          orderBy: [{ name: 'asc' }],
          include: {
            enrolments: {
              where: { status: 'ACTIVE', student: { status: { not: 'ARCHIVED' } } },
              select: { studentUserId: true },
            },
          },
        });

        // Published/Closed assessments in the date range (by startAt if set, or publishedAt/createdAt)
        const assessments = await prisma.assessment.findMany({
          where: {
            batchId: { in: batches.map((b) => b.id) },
            status: { in: ['PUBLISHED', 'CLOSED'] },
            OR: [
              {
                startAt: {
                  gte: range.startUtc,
                  lte: range.endUtc,
                },
              },
              {
                startAt: null,
                createdAt: {
                  gte: range.startUtc,
                  lte: range.endUtc,
                },
              },
            ],
          },
          include: {
            attempts: {
              where: { status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
              orderBy: [{ attemptNumber: 'desc' }],
              select: {
                id: true,
                studentUserId: true,
                attemptNumber: true,
                totalMarks: true,
                maxMarks: true,
                unattemptedCount: true,
              },
            },
          },
        });

        const batchRows = batches.map((b) => {
          const activeStudentIds = new Set(b.enrolments.map((e) => e.studentUserId));
          const activeStudentCount = activeStudentIds.size;
          const batchAssessments = assessments.filter((a) => a.batchId === b.id);

          let publishedAssessmentCount = 0;
          let resultsPublishedAssessmentCount = 0;
          let totalAttemptedCount = 0;
          let totalNotAttemptedCount = 0;
          const publishedPercentages: number[] = [];

          for (const a of batchAssessments) {
            publishedAssessmentCount += 1;
            const isResultPublished = a.type === 'QUIZ' || a.resultsPublished;
            if (isResultPublished) {
              resultsPublishedAssessmentCount += 1;
            }

            // Deduplicate latest finalized attempt per student on this assessment
            const latestByStudent = new Map<
              string,
              { totalMarks: number; maxMarks: number; isSubjectiveNoPhotos: boolean }
            >();
            for (const att of a.attempts) {
              if (!latestByStudent.has(att.studentUserId)) {
                const isSubjectiveNoPhotos =
                  a.type === 'SUBJECTIVE' && att.unattemptedCount > 0;
                latestByStudent.set(att.studentUserId, {
                  totalMarks: att.totalMarks,
                  maxMarks: att.maxMarks,
                  isSubjectiveNoPhotos,
                });
              }
            }

            let attemptedOnThis = 0;
            for (const [, attInfo] of latestByStudent.entries()) {
              if (attInfo.isSubjectiveNoPhotos) continue;
              attemptedOnThis += 1;
              if (isResultPublished && attInfo.maxMarks > 0) {
                publishedPercentages.push((attInfo.totalMarks / attInfo.maxMarks) * 100);
              }
            }

            // All active students in the batch who did not attempt (plus any subjective 0-photo rows) count as not-attempted
            const notAttemptedOnThis = Math.max(0, activeStudentCount - attemptedOnThis);
            totalAttemptedCount += attemptedOnThis;
            totalNotAttemptedCount += notAttemptedOnThis;
          }

          const averagePublishedPercentage =
            publishedPercentages.length > 0
              ? Math.round(
                  (publishedPercentages.reduce((s, p) => s + p, 0) /
                    publishedPercentages.length) *
                    100,
                ) / 100
              : null;

          return {
            batchId: b.id,
            batchName: b.name,
            batchCode: b.code,
            batchType: b.type,
            examTrack: b.examTrack,
            activeStudentCount,
            publishedAssessmentCount,
            resultsPublishedAssessmentCount,
            attemptedCount: totalAttemptedCount,
            notAttemptedCount: totalNotAttemptedCount,
            averagePublishedPercentage,
          };
        });

        sendOk(res, {
          range: { from: range.from, to: range.to },
          batches: batchRows,
        });
      },
    },

    // =========================================================================
    // 4. PEOPLE REPORT (Admin ONLY — D-35d)
    // =========================================================================
    {
      method: 'get',
      path: '/admin/reports/people',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        z.object({}).strict().parse(req.query);
        const [users, batches, courses] = await Promise.all([
          prisma.user.findMany({
            select: { id: true, role: true, status: true },
          }),
          prisma.batch.findMany({
            where: { status: { not: 'ARCHIVED' } },
            orderBy: [{ name: 'asc' }],
            include: {
              enrolments: {
                select: { status: true, studentUserId: true },
              },
              batchTeachers: {
                select: { teacherUserId: true },
              },
            },
          }),
          prisma.course.findMany({
            where: { status: { not: 'ARCHIVED' } },
            orderBy: [{ title: 'asc' }],
            include: {
              subject: { select: { id: true, name: true } },
              batchCourses: {
                include: {
                  batch: {
                    include: {
                      enrolments: {
                        where: { status: 'ACTIVE' },
                        select: { studentUserId: true },
                      },
                    },
                  },
                },
              },
            },
          }),
        ]);

        const countRoleStatus = (role: string, status: string) =>
          users.filter((u) => u.role === role && u.status === status).length;

        const userCounts = {
          students: {
            active: countRoleStatus('STUDENT', 'ACTIVE'),
            inactive: countRoleStatus('STUDENT', 'INACTIVE'),
            archived: countRoleStatus('STUDENT', 'ARCHIVED'),
            total: users.filter((u) => u.role === 'STUDENT').length,
          },
          teachers: {
            active: countRoleStatus('TEACHER', 'ACTIVE'),
            inactive: countRoleStatus('TEACHER', 'INACTIVE'),
            archived: countRoleStatus('TEACHER', 'ARCHIVED'),
            total: users.filter((u) => u.role === 'TEACHER').length,
          },
          managers: {
            active: countRoleStatus('MANAGER', 'ACTIVE'),
            inactive: countRoleStatus('MANAGER', 'INACTIVE'),
            archived: countRoleStatus('MANAGER', 'ARCHIVED'),
            total: users.filter((u) => u.role === 'MANAGER').length,
          },
          admins: {
            active: countRoleStatus('ADMIN', 'ACTIVE'),
            inactive: countRoleStatus('ADMIN', 'INACTIVE'),
            archived: countRoleStatus('ADMIN', 'ARCHIVED'),
            total: users.filter((u) => u.role === 'ADMIN').length,
          },
        };

        const studentsPerBatch = batches.map((b) => ({
          batchId: b.id,
          batchName: b.name,
          batchCode: b.code,
          batchType: b.type,
          examTrack: b.examTrack,
          batchStatus: b.status,
          activeStudents: b.enrolments.filter((e) => e.status === 'ACTIVE').length,
          completedStudents: b.enrolments.filter((e) => e.status === 'COMPLETED').length,
          droppedStudents: b.enrolments.filter((e) => e.status === 'DROPPED').length,
          assignedTeachers: b.batchTeachers.length,
        }));

        const studentsPerCourse = courses.map((c) => {
          const uniqueActiveStudents = new Set<string>();
          for (const bc of c.batchCourses) {
            if (bc.batch.status === 'ARCHIVED') continue;
            for (const enr of bc.batch.enrolments) {
              uniqueActiveStudents.add(enr.studentUserId);
            }
          }
          return {
            courseId: c.id,
            courseTitle: c.title,
            subjectName: c.subject.name,
            courseStatus: c.status,
            linkedBatchCount: c.batchCourses.filter((bc) => bc.batch.status !== 'ARCHIVED').length,
            activeStudentCount: uniqueActiveStudents.size,
          };
        });

        sendOk(res, {
          userCounts,
          studentsPerBatch,
          studentsPerCourse,
        });
      },
    },
  ];
}
