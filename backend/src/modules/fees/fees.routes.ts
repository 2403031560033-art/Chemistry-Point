import type { PrismaClient, Role, User } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { getIstDateString } from '../../lib/time.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { uuidParam } from '../users/users.schemas.js';
import {
  allocateToOldestInstalments,
  buildMonthlyDueDates,
  computeFinancialYear,
  deriveInstalmentStatus,
  diffDaysYmd,
  formatReceiptNumber,
  splitInstalmentsPaise,
} from './fees.calc.js';

const ADMIN_ONLY = access(['ADMIN']);
const ADMIN_OR_MANAGER = access(['ADMIN', 'MANAGER']);
const STUDENT_ONLY = access(['STUDENT']);
const RECEIPT_VIEWERS = access(['ADMIN', 'MANAGER', 'STUDENT']);

const DEFAULT_INSTITUTE_SETTINGS = {
  id: 'default',
  instituteName: 'Chemistry Point',
  address: 'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
  phone1: '9336366995',
  phone2: '8924078524',
  gstNumber: null as string | null,
};

const ymdRegex = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ymRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const updateSettingsSchema = z
  .object({
    instituteName: z.string().trim().min(1, 'Institute name is required.').max(160),
    address: z.string().trim().min(1, 'Address is required.').max(500),
    phone1: z.string().trim().min(5, 'Primary phone is required.').max(20),
    phone2: optionalText(20),
    gstNumber: optionalText(32),
  })
  .strict();

const upsertFeePlanSchema = z
  .object({
    totalFeePaise: z.coerce
      .number()
      .int('Total fee must be an integer in paise.')
      .min(1, 'Total fee in paise must be greater than 0.')
      .max(100_000_000),
    instalmentCount: z.coerce
      .number()
      .int()
      .min(1, 'At least 1 instalment is required.')
      .max(60, 'Maximum 60 monthly instalments.'),
    dueDayOfMonth: z.coerce
      .number()
      .int()
      .min(1, 'Due day must be between 1 and 28.')
      .max(28, 'Due day must be between 1 and 28.'),
  })
  .strict();

const createFeeAccountSchema = z
  .object({
    studentUserId: z.string().uuid('Select a valid student.'),
    courseId: z.string().uuid('Select a valid course.'),
    startMonth: z
      .string()
      .trim()
      .regex(ymRegex, 'startMonth must be in YYYY-MM format (e.g. 2026-04).'),
  })
  .strict();

const updateInstalmentsSchema = z
  .object({
    instalments: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            amountPaise: z.coerce
              .number()
              .int()
              .min(1, 'Instalment amount in paise must be greater than 0.'),
            dueDate: z
              .string()
              .trim()
              .regex(ymdRegex, 'Due date must be in YYYY-MM-DD format.'),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

const recordPaymentSchema = z
  .object({
    amountPaise: z.coerce
      .number()
      .int('Payment amount must be a whole number of paise.')
      .min(1, 'Payment amount in paise must be greater than 0.')
      .max(100_000_000),
    method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']),
    paymentDate: z
      .string()
      .trim()
      .regex(ymdRegex, 'Payment date must be in YYYY-MM-DD format.'),
    reference: optionalText(120),
    note: optionalText(500),
    idempotencyKey: optionalText(120),
  })
  .strict();

const reversePaymentSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'A reversal reason (at least 3 characters) is required.')
      .max(500),
  })
  .strict();

function idParam(raw: unknown, label = 'Resource'): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound(`${label} not found.`);
  return parsed.data;
}

export class FeesService {
  constructor(private readonly prisma: PrismaClient) {}

  async getOrEnsureSettings() {
    const existing = await this.prisma.instituteSettings.findUnique({
      where: { id: 'default' },
    });
    if (existing) return existing;
    return this.prisma.instituteSettings.upsert({
      where: { id: 'default' },
      create: DEFAULT_INSTITUTE_SETTINGS,
      update: {},
    });
  }

  async updateSettings(
    actor: AuditActor & { id: string },
    input: z.infer<typeof updateSettingsSchema>,
    ctx: AuditContext,
  ) {
    const before = await this.getOrEnsureSettings();
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.instituteSettings.update({
        where: { id: 'default' },
        data: {
          instituteName: input.instituteName,
          address: input.address,
          phone1: input.phone1,
          phone2: input.phone2 ?? null,
          gstNumber: input.gstNumber ?? null,
          updatedById: actor.id,
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.INSTITUTE_SETTINGS_UPDATED,
          entityType: 'InstituteSettings',
          entityId: 'default',
          before: {
            instituteName: before.instituteName,
            address: before.address,
            phone1: before.phone1,
            phone2: before.phone2,
            gstNumber: before.gstNumber,
          },
          after: {
            instituteName: updated.instituteName,
            address: updated.address,
            phone1: updated.phone1,
            phone2: updated.phone2,
            gstNumber: updated.gstNumber,
          },
          context: ctx,
        },
        tx,
      );

      return updated;
    });
  }

  async listCourseFeePlans() {
    const courses = await this.prisma.course.findMany({
      where: { status: { not: 'ARCHIVED' } },
      include: {
        subject: { select: { id: true, name: true } },
        feePlan: true,
      },
      orderBy: [{ title: 'asc' }],
    });

    return courses.map((c) => ({
      courseId: c.id,
      courseTitle: c.title,
      courseStatus: c.status,
      subject: c.subject,
      feePlan: c.feePlan
        ? {
            id: c.feePlan.id,
            totalFeePaise: c.feePlan.totalFeePaise,
            instalmentCount: c.feePlan.instalmentCount,
            dueDayOfMonth: c.feePlan.dueDayOfMonth,
            updatedAt: c.feePlan.updatedAt.toISOString(),
          }
        : null,
    }));
  }

  async upsertCourseFeePlan(
    actor: AuditActor & { id: string },
    courseId: string,
    input: z.infer<typeof upsertFeePlanSchema>,
    ctx: AuditContext,
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: { feePlan: true },
    });
    if (!course || course.status === 'ARCHIVED') {
      throw notFound('Course not found.');
    }

    // Validate split works cleanly
    splitInstalmentsPaise(input.totalFeePaise, input.instalmentCount);

    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.courseFeePlan.upsert({
        where: { courseId },
        create: {
          courseId,
          totalFeePaise: input.totalFeePaise,
          instalmentCount: input.instalmentCount,
          dueDayOfMonth: input.dueDayOfMonth,
          updatedById: actor.id,
        },
        update: {
          totalFeePaise: input.totalFeePaise,
          instalmentCount: input.instalmentCount,
          dueDayOfMonth: input.dueDayOfMonth,
          updatedById: actor.id,
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.COURSE_FEE_PLAN_SAVED,
          entityType: 'CourseFeePlan',
          entityId: saved.id,
          before: course.feePlan
            ? {
                totalFeePaise: course.feePlan.totalFeePaise,
                instalmentCount: course.feePlan.instalmentCount,
                dueDayOfMonth: course.feePlan.dueDayOfMonth,
              }
            : undefined,
          after: {
            courseId,
            totalFeePaise: saved.totalFeePaise,
            instalmentCount: saved.instalmentCount,
            dueDayOfMonth: saved.dueDayOfMonth,
          },
          context: ctx,
        },
        tx,
      );

      return {
        id: saved.id,
        courseId: saved.courseId,
        courseTitle: course.title,
        totalFeePaise: saved.totalFeePaise,
        instalmentCount: saved.instalmentCount,
        dueDayOfMonth: saved.dueDayOfMonth,
        updatedAt: saved.updatedAt.toISOString(),
      };
    });
  }

  async listStudentsForFees() {
    const students = await this.prisma.user.findMany({
      where: { role: 'STUDENT', status: { not: 'ARCHIVED' } },
      include: {
        enrolments: {
          where: { status: 'ACTIVE', batch: { status: { not: 'ARCHIVED' } } },
          include: {
            batch: {
              include: {
                batchCourses: {
                  include: {
                    course: {
                      include: { feePlan: true },
                    },
                  },
                },
              },
            },
          },
        },
        feeAccounts: {
          select: { id: true, courseId: true },
        },
      },
      orderBy: [{ name: 'asc' }],
    });

    return students.map((stu) => {
      const existingCourseIds = new Set(stu.feeAccounts.map((fa) => fa.courseId));
      const suggestedMap = new Map<
        string,
        {
          courseId: string;
          courseTitle: string;
          batchName: string;
          batchCode: string;
          hasFeeAccount: boolean;
          feePlan: {
            totalFeePaise: number;
            instalmentCount: number;
            dueDayOfMonth: number;
          } | null;
        }
      >();

      const activeBatches = stu.enrolments.map((e) => ({
        batchId: e.batch.id,
        name: e.batch.name,
        code: e.batch.code,
        type: e.batch.type,
      }));

      // Suggest courses ONLY from active non-Ranker (NORMAL) enrolments (D-31a)
      for (const enr of stu.enrolments) {
        if (enr.batch.type === 'RANKER') continue;
        for (const bc of enr.batch.batchCourses) {
          if (bc.course.status === 'ARCHIVED') continue;
          if (!suggestedMap.has(bc.course.id)) {
            suggestedMap.set(bc.course.id, {
              courseId: bc.course.id,
              courseTitle: bc.course.title,
              batchName: enr.batch.name,
              batchCode: enr.batch.code,
              hasFeeAccount: existingCourseIds.has(bc.course.id),
              feePlan: bc.course.feePlan
                ? {
                    totalFeePaise: bc.course.feePlan.totalFeePaise,
                    instalmentCount: bc.course.feePlan.instalmentCount,
                    dueDayOfMonth: bc.course.feePlan.dueDayOfMonth,
                  }
                : null,
            });
          }
        }
      }

      return {
        id: stu.id,
        loginId: stu.loginId,
        name: stu.name,
        phone: stu.phone,
        activeBatches,
        suggestedCourses: [...suggestedMap.values()],
      };
    });
  }

  async createFeeAccount(
    actor: AuditActor & { id: string },
    input: z.infer<typeof createFeeAccountSchema>,
    ctx: AuditContext,
  ) {
    const student = await this.prisma.user.findUnique({
      where: { id: input.studentUserId },
      include: {
        enrolments: {
          where: { status: 'ACTIVE', batch: { status: { not: 'ARCHIVED' } } },
          include: {
            batch: {
              include: {
                batchCourses: true,
              },
            },
          },
        },
      },
    });
    if (!student || student.role !== 'STUDENT' || student.status === 'ARCHIVED') {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected student does not exist or is archived.');
    }

    const course = await this.prisma.course.findUnique({
      where: { id: input.courseId },
      include: { feePlan: true },
    });
    if (!course || course.status === 'ARCHIVED') {
      throw badRequest(ErrorCode.INVALID_REFERENCE, 'Selected course does not exist or is archived.');
    }

    // Check enrolments linking student to this course: Ranker Batch enrolments create NO fee (D-31a)
    const matchingEnrolments = student.enrolments.filter((e) =>
      e.batch.batchCourses.some((bc) => bc.courseId === input.courseId),
    );
    const hasNormalEnrolment = matchingEnrolments.some((e) => e.batch.type === 'NORMAL');
    const hasRankerEnrolment = matchingEnrolments.some((e) => e.batch.type === 'RANKER');

    if (!hasNormalEnrolment && hasRankerEnrolment) {
      throw badRequest(
        ErrorCode.RANKER_COURSE_NO_FEE,
        'Ranker Batch enrolments create no fee.',
      );
    }
    if (!hasNormalEnrolment) {
      throw badRequest(
        ErrorCode.INVALID_REFERENCE,
        'Student does not have an active non-Ranker batch enrolment for this course.',
      );
    }

    if (!course.feePlan) {
      throw badRequest(
        ErrorCode.FEE_PLAN_NOT_SET,
        'Set a course fee plan for this course before creating a student fee account.',
      );
    }

    const existingAccount = await this.prisma.feeAccount.findUnique({
      where: {
        studentUserId_courseId: {
          studentUserId: input.studentUserId,
          courseId: input.courseId,
        },
      },
    });
    if (existingAccount) {
      throw conflict(
        ErrorCode.FEE_ACCOUNT_ALREADY_EXISTS,
        'A fee account already exists for this student and course.',
      );
    }

    const plan = course.feePlan;
    const amounts = splitInstalmentsPaise(plan.totalFeePaise, plan.instalmentCount);
    const dueDates = buildMonthlyDueDates(
      input.startMonth,
      plan.instalmentCount,
      plan.dueDayOfMonth,
    );

    const createdId = await this.prisma.$transaction(async (tx) => {
      const account = await tx.feeAccount.create({
        data: {
          studentUserId: input.studentUserId,
          courseId: input.courseId,
          startMonth: input.startMonth,
          totalFeePaise: plan.totalFeePaise,
          instalmentCount: plan.instalmentCount,
          dueDayOfMonth: plan.dueDayOfMonth,
          createdById: actor.id,
        },
      });

      for (let i = 0; i < amounts.length; i++) {
        await tx.feeInstalment.create({
          data: {
            feeAccountId: account.id,
            instalmentNumber: i + 1,
            dueDate: dueDates[i]!,
            amountPaise: amounts[i]!,
          },
        });
      }

      await writeAudit(
        {
          actor,
          action: AuditAction.FEE_ACCOUNT_CREATED,
          entityType: 'FeeAccount',
          entityId: account.id,
          after: {
            studentUserId: account.studentUserId,
            courseId: account.courseId,
            startMonth: account.startMonth,
            totalFeePaise: account.totalFeePaise,
            instalmentCount: account.instalmentCount,
            dueDayOfMonth: account.dueDayOfMonth,
          },
          context: ctx,
        },
        tx,
      );

      return account.id;
    });

    return this.getFeeAccountDetail(createdId);
  }

  private async buildAccountDto(accountId: string, todayIst: string = getIstDateString(new Date())) {
    const acc = await this.prisma.feeAccount.findUnique({
      where: { id: accountId },
      include: {
        student: {
          select: {
            id: true,
            loginId: true,
            name: true,
            phone: true,
            enrolments: {
              where: { status: 'ACTIVE', batch: { status: { not: 'ARCHIVED' } } },
              include: { batch: { select: { id: true, name: true, code: true, type: true } } },
            },
          },
        },
        course: { select: { id: true, title: true } },
        instalments: {
          orderBy: [{ instalmentNumber: 'asc' }],
          include: {
            allocations: { select: { allocatedPaise: true } },
          },
        },
        ledgerEntries: {
          orderBy: [{ createdAt: 'desc' }],
          include: {
            receipt: { select: { id: true, receiptNumber: true, status: true } },
            reversalEntry: { select: { id: true, createdAt: true, reversalReason: true } },
            allocations: {
              orderBy: [{ createdAt: 'asc' }],
              select: {
                id: true,
                instalmentId: true,
                allocatedPaise: true,
                createdAt: true,
              },
            },
          },
        },
        receipts: {
          orderBy: [{ createdAt: 'desc' }],
        },
      },
    });
    if (!acc) throw notFound('Fee account not found.');

    // Outstanding is ALWAYS derived on the server from the ledger: total - payments + reversals
    let totalPaymentsPaise = 0;
    let totalReversalsPaise = 0;
    for (const entry of acc.ledgerEntries) {
      if (entry.kind === 'PAYMENT') totalPaymentsPaise += entry.amountPaise;
      else if (entry.kind === 'REVERSAL') totalReversalsPaise += entry.amountPaise;
    }
    const netPaidPaise = totalPaymentsPaise - totalReversalsPaise;
    const outstandingPaise = acc.totalFeePaise - netPaidPaise;

    const instalments = acc.instalments.map((inst) => {
      const paidPaise = inst.allocations.reduce((sum, a) => sum + a.allocatedPaise, 0);
      const unpaidPaise = Math.max(0, inst.amountPaise - paidPaise);
      const status = deriveInstalmentStatus({
        amountPaise: inst.amountPaise,
        paidPaise,
        dueDate: inst.dueDate,
        todayIst,
      });
      return {
        id: inst.id,
        instalmentNumber: inst.instalmentNumber,
        dueDate: inst.dueDate,
        amountPaise: inst.amountPaise,
        paidPaise,
        unpaidPaise,
        status,
      };
    });

    const nextUnpaid = instalments.find((i) => i.unpaidPaise > 0) ?? null;

    return {
      id: acc.id,
      student: {
        id: acc.student.id,
        loginId: acc.student.loginId,
        name: acc.student.name,
        phone: acc.student.phone,
        batches: acc.student.enrolments.map((e) => e.batch),
      },
      course: acc.course,
      startMonth: acc.startMonth,
      totalFeePaise: acc.totalFeePaise,
      paidPaise: netPaidPaise,
      outstandingPaise,
      instalmentCount: acc.instalmentCount,
      dueDayOfMonth: acc.dueDayOfMonth,
      nextDueDate: nextUnpaid?.dueDate ?? null,
      instalments,
      ledgerEntries: acc.ledgerEntries.map((e) => ({
        id: e.id,
        kind: e.kind,
        amountPaise: e.amountPaise,
        method: e.method,
        paymentDate: e.paymentDate,
        reference: e.reference,
        note: e.note,
        reversedPaymentId: e.reversedPaymentId,
        reversalReason: e.reversalReason,
        isReversed: Boolean(e.reversalEntry),
        balanceAfterPaise: e.balanceAfterPaise,
        actorUserId: e.actorUserId,
        actorRole: e.actorRole,
        actorName: e.actorName,
        actorLoginId: e.actorLoginId,
        receipt: e.receipt,
        allocations: e.allocations.map((a) => ({
          id: a.id,
          instalmentId: a.instalmentId,
          allocatedPaise: a.allocatedPaise,
          createdAt: a.createdAt.toISOString(),
        })),
        createdAt: e.createdAt.toISOString(),
      })),
      receipts: acc.receipts.map((r) => ({
        id: r.id,
        receiptNumber: r.receiptNumber,
        financialYear: r.financialYear,
        paymentEntryId: r.paymentEntryId,
        status: r.status,
        reversedAt: r.reversedAt?.toISOString() ?? null,
        reversalReason: r.reversalReason,
        amountPaise: r.amountPaise,
        method: r.method,
        paymentDate: r.paymentDate,
        reference: r.reference,
        balanceAfterPaise: r.balanceAfterPaise,
        receivedByName: r.receivedByName,
        receivedByLoginId: r.receivedByLoginId,
        receivedByRole: r.receivedByRole,
        createdAt: r.createdAt.toISOString(),
      })),
      createdAt: acc.createdAt.toISOString(),
    };
  }

  async listFeeAccounts(todayIst: string = getIstDateString(new Date())) {
    const accounts = await this.prisma.feeAccount.findMany({
      select: { id: true },
      orderBy: [{ createdAt: 'desc' }],
    });
    return Promise.all(accounts.map((a) => this.buildAccountDto(a.id, todayIst)));
  }

  async getFeeAccountDetail(accountId: string, todayIst?: string) {
    return this.buildAccountDto(accountId, todayIst);
  }

  async updateInstalments(
    actor: AuditActor & { id: string },
    accountId: string,
    input: z.infer<typeof updateInstalmentsSchema>,
    ctx: AuditContext,
  ) {
    const account = await this.prisma.feeAccount.findUnique({
      where: { id: accountId },
      include: {
        instalments: {
          orderBy: [{ instalmentNumber: 'asc' }],
          include: { allocations: { select: { allocatedPaise: true } } },
        },
      },
    });
    if (!account) throw notFound('Fee account not found.');

    const byId = new Map(account.instalments.map((i) => [i.id, i]));
    const updatesById = new Map<string, { amountPaise: number; dueDate: string }>();

    for (const item of input.instalments) {
      const existing = byId.get(item.id);
      if (!existing) {
        throw badRequest(
          ErrorCode.INVALID_REFERENCE,
          'One or more instalments do not belong to this fee account.',
        );
      }
      const paidPaise = existing.allocations.reduce((sum, a) => sum + a.allocatedPaise, 0);
      if (item.amountPaise < paidPaise) {
        throw badRequest(
          ErrorCode.VALIDATION_ERROR,
          `Instalment #${existing.instalmentNumber} amount (${item.amountPaise}) cannot be less than already paid amount (${paidPaise}).`,
        );
      }
      updatesById.set(item.id, { amountPaise: item.amountPaise, dueDate: item.dueDate });
    }

    const nextAmounts = account.instalments.map(
      (i) => updatesById.get(i.id)?.amountPaise ?? i.amountPaise,
    );
    const nextSum = nextAmounts.reduce((sum, a) => sum + a, 0);
    if (nextSum !== account.totalFeePaise) {
      throw badRequest(
        ErrorCode.INSTALMENT_SUM_MISMATCH,
        `Instalment sum (${nextSum} paise) must equal the total fee (${account.totalFeePaise} paise).`,
      );
    }

    const beforeSnapshot = account.instalments.map((i) => ({
      instalmentNumber: i.instalmentNumber,
      amountPaise: i.amountPaise,
      dueDate: i.dueDate,
    }));

    await this.prisma.$transaction(async (tx) => {
      for (const [instId, upd] of updatesById.entries()) {
        await tx.feeInstalment.update({
          where: { id: instId },
          data: {
            amountPaise: upd.amountPaise,
            dueDate: upd.dueDate,
          },
        });
      }

      const afterInstalments = await tx.feeInstalment.findMany({
        where: { feeAccountId: accountId },
        orderBy: [{ instalmentNumber: 'asc' }],
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.FEE_INSTALMENT_UPDATED,
          entityType: 'FeeAccount',
          entityId: accountId,
          before: beforeSnapshot,
          after: afterInstalments.map((i) => ({
            instalmentNumber: i.instalmentNumber,
            amountPaise: i.amountPaise,
            dueDate: i.dueDate,
          })),
          context: ctx,
        },
        tx,
      );
    });

    return this.getFeeAccountDetail(accountId);
  }

  async recordPayment(
    actorUser: User,
    actor: AuditActor,
    accountId: string,
    input: z.infer<typeof recordPaymentSchema>,
    headerIdempotencyKey: string | undefined,
    ctx: AuditContext,
    receiptCreatedDateIstOverride?: string,
  ) {
    const receiptCreatedDateIst =
      receiptCreatedDateIstOverride ?? getIstDateString(new Date());
    if (input.paymentDate > receiptCreatedDateIst) {
      throw badRequest(
        ErrorCode.FUTURE_PAYMENT_DATE,
        `Payment date (${input.paymentDate}) cannot be in the future (today in IST is ${receiptCreatedDateIst}).`,
      );
    }

    const idempotencyKey =
      (input.idempotencyKey ?? headerIdempotencyKey ?? '').trim() || null;

    const txResult = await this.prisma.$transaction(async (tx) => {
      // 1. Acquire a row-level lock on the FeeAccount so simultaneous payments serialize cleanly
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "FeeAccount" WHERE "id" = ${accountId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) {
        throw notFound('Fee account not found.');
      }

      // 2. Idempotency check inside the row-locked transaction
      if (idempotencyKey) {
        const existingEntry = await tx.feeLedgerEntry.findUnique({
          where: {
            feeAccountId_idempotencyKey: {
              feeAccountId: accountId,
              idempotencyKey,
            },
          },
          include: { receipt: true },
        });
        if (existingEntry) {
          return {
            replayed: true,
            paymentEntryId: existingEntry.id,
            receiptId: existingEntry.receipt?.id ?? null,
          };
        }
      }

      const account = await tx.feeAccount.findUniqueOrThrow({
        where: { id: accountId },
        include: {
          student: { select: { id: true, loginId: true, name: true } },
          course: { select: { id: true, title: true } },
          instalments: {
            orderBy: [{ instalmentNumber: 'asc' }],
            include: { allocations: { select: { allocatedPaise: true } } },
          },
          ledgerEntries: {
            select: { kind: true, amountPaise: true },
          },
        },
      });

      let paidSoFar = 0;
      for (const e of account.ledgerEntries) {
        if (e.kind === 'PAYMENT') paidSoFar += e.amountPaise;
        else if (e.kind === 'REVERSAL') paidSoFar -= e.amountPaise;
      }
      const outstandingBefore = account.totalFeePaise - paidSoFar;

      if (input.amountPaise > outstandingBefore) {
        throw badRequest(
          ErrorCode.OVERPAYMENT_NOT_ALLOWED,
          `Payment of ${input.amountPaise} paise exceeds the outstanding amount of ${outstandingBefore} paise.`,
        );
      }

      const balanceAfterPaise = outstandingBefore - input.amountPaise;

      const allocations = allocateToOldestInstalments({
        amountPaise: input.amountPaise,
        instalments: account.instalments.map((inst) => ({
          id: inst.id,
          instalmentNumber: inst.instalmentNumber,
          amountPaise: inst.amountPaise,
          paidPaise: inst.allocations.reduce((sum, a) => sum + a.allocatedPaise, 0),
        })),
      });

      const paymentEntry = await tx.feeLedgerEntry.create({
        data: {
          feeAccountId: accountId,
          kind: 'PAYMENT',
          amountPaise: input.amountPaise,
          method: input.method,
          paymentDate: input.paymentDate,
          reference: input.reference ?? null,
          note: input.note ?? null,
          idempotencyKey,
          balanceAfterPaise,
          actorUserId: actorUser.id,
          actorRole: actorUser.role,
          actorName: actorUser.name,
          actorLoginId: actorUser.loginId,
        },
      });

      for (const alloc of allocations) {
        await tx.feePaymentAllocation.create({
          data: {
            ledgerEntryId: paymentEntry.id,
            instalmentId: alloc.instalmentId,
            allocatedPaise: alloc.allocatedPaise,
          },
        });
      }

      // 3. Atomic sequential receipt number per financial year (April–March).
      //    Financial year comes from the date the receipt is CREATED in the institute time zone (IST),
      //    NOT from the paymentDate (Check 2).
      const fy = computeFinancialYear(receiptCreatedDateIst);
      const seqRows = await tx.$queryRaw<Array<{ lastSeq: number }>>`
        INSERT INTO "FeeReceiptCounter" ("financialYear", "lastSeq", "updatedAt")
        VALUES (${fy}, 1, CURRENT_TIMESTAMP)
        ON CONFLICT ("financialYear")
        DO UPDATE SET "lastSeq" = "FeeReceiptCounter"."lastSeq" + 1, "updatedAt" = CURRENT_TIMESTAMP
        RETURNING "lastSeq"
      `;
      const seq = Number(seqRows[0]!.lastSeq);
      const receiptNumber = formatReceiptNumber(fy, seq);

      const receipt = await tx.feeReceipt.create({
        data: {
          receiptNumber,
          financialYear: fy,
          sequenceNumber: seq,
          feeAccountId: accountId,
          paymentEntryId: paymentEntry.id,
          status: 'ISSUED',
          studentName: account.student.name,
          studentLoginId: account.student.loginId,
          courseTitle: account.course.title,
          amountPaise: input.amountPaise,
          method: input.method,
          paymentDate: input.paymentDate,
          reference: input.reference ?? null,
          balanceAfterPaise,
          receivedByName: actorUser.name,
          receivedByLoginId: actorUser.loginId,
          receivedByRole: actorUser.role,
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.FEE_PAYMENT_RECORDED,
          entityType: 'FeeLedgerEntry',
          entityId: paymentEntry.id,
          after: {
            feeAccountId: accountId,
            amountPaise: paymentEntry.amountPaise,
            method: paymentEntry.method,
            paymentDate: paymentEntry.paymentDate,
            balanceAfterPaise,
            actorRole: actorUser.role,
            actorLoginId: actorUser.loginId,
            receiptNumber,
            allocations,
          },
          context: ctx,
        },
        tx,
      );

      await writeAudit(
        {
          actor,
          action: AuditAction.FEE_RECEIPT_ISSUED,
          entityType: 'FeeReceipt',
          entityId: receipt.id,
          after: {
            receiptNumber: receipt.receiptNumber,
            feeAccountId: accountId,
            paymentEntryId: paymentEntry.id,
            amountPaise: receipt.amountPaise,
            receivedByRole: actorUser.role,
          },
          context: ctx,
        },
        tx,
      );

      return {
        replayed: false,
        paymentEntryId: paymentEntry.id,
        receiptId: receipt.id,
      };
    });

    const accountDetail = await this.getFeeAccountDetail(accountId);
    const receiptDetail = txResult.receiptId
      ? await this.getReceiptForViewer(actorUser, txResult.receiptId)
      : null;

    return {
      replayed: txResult.replayed,
      paymentEntryId: txResult.paymentEntryId,
      receipt: receiptDetail,
      account: accountDetail,
    };
  }

  async reversePayment(
    actorUser: User,
    actor: AuditActor,
    paymentId: string,
    input: z.infer<typeof reversePaymentSchema>,
    ctx: AuditContext,
  ) {
    const target = await this.prisma.feeLedgerEntry.findUnique({
      where: { id: paymentId },
      select: { id: true, feeAccountId: true, kind: true },
    });
    if (!target || target.kind !== 'PAYMENT') {
      throw notFound('Payment entry not found.');
    }

    const todayIst = getIstDateString(new Date());

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "FeeAccount" WHERE "id" = ${target.feeAccountId}::uuid FOR UPDATE
      `;

      const payment = await tx.feeLedgerEntry.findUniqueOrThrow({
        where: { id: paymentId },
        include: {
          reversalEntry: true,
          allocations: true,
          receipt: true,
          feeAccount: {
            include: {
              ledgerEntries: { select: { kind: true, amountPaise: true } },
            },
          },
        },
      });

      if (payment.reversalEntry) {
        throw conflict(
          ErrorCode.PAYMENT_ALREADY_REVERSED,
          'This payment has already been reversed.',
        );
      }

      let paidSoFar = 0;
      for (const e of payment.feeAccount.ledgerEntries) {
        if (e.kind === 'PAYMENT') paidSoFar += e.amountPaise;
        else if (e.kind === 'REVERSAL') paidSoFar -= e.amountPaise;
      }
      const outstandingBefore = payment.feeAccount.totalFeePaise - paidSoFar;
      const balanceAfterPaise = outstandingBefore + payment.amountPaise;

      const reversal = await tx.feeLedgerEntry.create({
        data: {
          feeAccountId: payment.feeAccountId,
          kind: 'REVERSAL',
          amountPaise: payment.amountPaise,
          method: payment.method,
          paymentDate: todayIst,
          reference: payment.reference,
          note: `Reversal of payment ${payment.id}`,
          reversedPaymentId: payment.id,
          reversalReason: input.reason,
          balanceAfterPaise,
          actorUserId: actorUser.id,
          actorRole: actorUser.role,
          actorName: actorUser.name,
          actorLoginId: actorUser.loginId,
        },
      });

      // Undo allocations with offsetting negative allocation rows (append-only!)
      for (const alloc of payment.allocations) {
        await tx.feePaymentAllocation.create({
          data: {
            ledgerEntryId: reversal.id,
            instalmentId: alloc.instalmentId,
            allocatedPaise: -alloc.allocatedPaise,
          },
        });
      }

      if (payment.receipt) {
        await tx.feeReceipt.update({
          where: { id: payment.receipt.id },
          data: {
            status: 'REVERSED',
            reversalEntryId: reversal.id,
            reversedAt: new Date(),
            reversalReason: input.reason,
          },
        });
      }

      await writeAudit(
        {
          actor,
          action: AuditAction.FEE_PAYMENT_REVERSED,
          entityType: 'FeeLedgerEntry',
          entityId: reversal.id,
          before: {
            reversedPaymentId: payment.id,
            amountPaise: payment.amountPaise,
            receiptNumber: payment.receipt?.receiptNumber ?? null,
          },
          after: {
            reversalEntryId: reversal.id,
            reversedPaymentId: payment.id,
            amountPaise: reversal.amountPaise,
            balanceAfterPaise,
            receiptStatus: 'REVERSED',
          },
          reason: input.reason,
          context: ctx,
        },
        tx,
      );
    });

    return this.getFeeAccountDetail(target.feeAccountId);
  }

  async getFollowUpLists(todayIst: string = getIstDateString(new Date())) {
    const instalments = await this.prisma.feeInstalment.findMany({
      include: {
        allocations: { select: { allocatedPaise: true } },
        feeAccount: {
          include: {
            student: {
              select: {
                id: true,
                loginId: true,
                name: true,
                phone: true,
                status: true,
                enrolments: {
                  where: { status: 'ACTIVE', batch: { status: { not: 'ARCHIVED' } } },
                  include: { batch: { select: { id: true, name: true, code: true, type: true } } },
                },
              },
            },
            course: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { instalmentNumber: 'asc' }],
    });

    const dueInNext7Days: Array<{
      instalmentId: string;
      instalmentNumber: number;
      feeAccountId: string;
      dueDate: string;
      amountPaise: number;
      paidPaise: number;
      unpaidPaise: number;
      status: string;
      daysUntilDue: number;
      student: {
        id: string;
        loginId: string;
        name: string;
        phone: string | null;
        batches: Array<{ id: string; name: string; code: string; type: string }>;
      };
      course: { id: string; title: string };
    }> = [];

    const overdue: Array<{
      instalmentId: string;
      instalmentNumber: number;
      feeAccountId: string;
      dueDate: string;
      amountPaise: number;
      paidPaise: number;
      unpaidPaise: number;
      status: string;
      daysOverdue: number;
      student: {
        id: string;
        loginId: string;
        name: string;
        phone: string | null;
        batches: Array<{ id: string; name: string; code: string; type: string }>;
      };
      course: { id: string; title: string };
    }> = [];

    for (const inst of instalments) {
      if (inst.feeAccount.student.status === 'ARCHIVED') continue;
      const paidPaise = inst.allocations.reduce((sum, a) => sum + a.allocatedPaise, 0);
      const unpaidPaise = Math.max(0, inst.amountPaise - paidPaise);
      if (unpaidPaise <= 0) continue;

      const status = deriveInstalmentStatus({
        amountPaise: inst.amountPaise,
        paidPaise,
        dueDate: inst.dueDate,
        todayIst,
      });

      const stuDto = {
        id: inst.feeAccount.student.id,
        loginId: inst.feeAccount.student.loginId,
        name: inst.feeAccount.student.name,
        phone: inst.feeAccount.student.phone,
        batches: inst.feeAccount.student.enrolments.map((e) => e.batch),
      };

      const diffFromTodayToDue = diffDaysYmd(inst.dueDate, todayIst);
      if (diffFromTodayToDue < 0) {
        overdue.push({
          instalmentId: inst.id,
          instalmentNumber: inst.instalmentNumber,
          feeAccountId: inst.feeAccountId,
          dueDate: inst.dueDate,
          amountPaise: inst.amountPaise,
          paidPaise,
          unpaidPaise,
          status,
          daysOverdue: Math.abs(diffFromTodayToDue),
          student: stuDto,
          course: inst.feeAccount.course,
        });
      } else if (diffFromTodayToDue <= 7) {
        dueInNext7Days.push({
          instalmentId: inst.id,
          instalmentNumber: inst.instalmentNumber,
          feeAccountId: inst.feeAccountId,
          dueDate: inst.dueDate,
          amountPaise: inst.amountPaise,
          paidPaise,
          unpaidPaise,
          status,
          daysUntilDue: diffFromTodayToDue,
          student: stuDto,
          course: inst.feeAccount.course,
        });
      }
    }

    return {
      todayIst,
      dueInNext7Days,
      overdue,
    };
  }

  async getReceiptForViewer(viewer: { id: string; role: Role }, receiptId: string) {
    const receipt = await this.prisma.feeReceipt.findUnique({
      where: { id: receiptId },
      include: {
        feeAccount: {
          select: {
            id: true,
            studentUserId: true,
            totalFeePaise: true,
          },
        },
      },
    });
    if (!receipt) throw notFound('Receipt not found.');

    if (viewer.role === 'STUDENT' && receipt.feeAccount.studentUserId !== viewer.id) {
      throw forbidden('You can view and print only your own fee receipts.');
    }

    const settings = await this.getOrEnsureSettings();

    return {
      id: receipt.id,
      receiptNumber: receipt.receiptNumber,
      financialYear: receipt.financialYear,
      sequenceNumber: receipt.sequenceNumber,
      feeAccountId: receipt.feeAccountId,
      paymentEntryId: receipt.paymentEntryId,
      status: receipt.status,
      reversedAt: receipt.reversedAt?.toISOString() ?? null,
      reversalReason: receipt.reversalReason,
      studentName: receipt.studentName,
      studentLoginId: receipt.studentLoginId,
      courseTitle: receipt.courseTitle,
      amountPaise: receipt.amountPaise,
      method: receipt.method,
      paymentDate: receipt.paymentDate,
      reference: receipt.reference,
      balanceAfterPaise: receipt.balanceAfterPaise,
      receivedByName: receipt.receivedByName,
      receivedByLoginId: receipt.receivedByLoginId,
      receivedByRole: receipt.receivedByRole,
      createdAt: receipt.createdAt.toISOString(),
      institute: {
        instituteName: settings.instituteName,
        address: settings.address,
        phone1: settings.phone1,
        phone2: settings.phone2,
        // Show GST number line ONLY if Admin has entered one in settings (D-31c)
        ...(settings.gstNumber && settings.gstNumber.trim()
          ? { gstNumber: settings.gstNumber.trim() }
          : { gstNumber: null }),
      },
    };
  }

  async getStudentFeesView(
    student: { id: string; role: Role },
    todayIst: string = getIstDateString(new Date()),
  ) {
    const accountIds = await this.prisma.feeAccount.findMany({
      where: { studentUserId: student.id },
      select: { id: true },
      orderBy: [{ createdAt: 'desc' }],
    });

    const accounts = await Promise.all(
      accountIds.map((a) => this.buildAccountDto(a.id, todayIst)),
    );

    const reminders = await this.prisma.feeReminder.findMany({
      where: { studentUserId: student.id },
      orderBy: [{ triggerDateIst: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    });

    // Live warning messages from 5 days before an unpaid instalment's due date and while overdue (D-25)
    const activeWarnings: Array<{
      instalmentId: string;
      courseTitle: string;
      instalmentNumber: number;
      dueDate: string;
      unpaidPaise: number;
      kind: 'UPCOMING_WITHIN_5_DAYS' | 'DUE_TODAY' | 'OVERDUE';
      message: string;
    }> = [];

    for (const acc of accounts) {
      for (const inst of acc.instalments) {
        if (inst.unpaidPaise <= 0) continue;
        const delta = diffDaysYmd(todayIst, inst.dueDate);
        if (delta >= -5) {
          const rupees = (inst.unpaidPaise / 100).toFixed(inst.unpaidPaise % 100 === 0 ? 0 : 2);
          const kind =
            delta < 0
              ? 'UPCOMING_WITHIN_5_DAYS'
              : delta === 0
                ? 'DUE_TODAY'
                : 'OVERDUE';
          const message =
            delta < 0
              ? `Upcoming fee instalment #${inst.instalmentNumber} (₹${rupees}) for ${acc.course.title} is due on ${inst.dueDate}.`
              : delta === 0
                ? `Fee instalment #${inst.instalmentNumber} (₹${rupees}) for ${acc.course.title} is due today (${inst.dueDate}).`
                : `Fee instalment #${inst.instalmentNumber} (₹${rupees}) for ${acc.course.title} is overdue since ${inst.dueDate}.`;
          activeWarnings.push({
            instalmentId: inst.id,
            courseTitle: acc.course.title,
            instalmentNumber: inst.instalmentNumber,
            dueDate: inst.dueDate,
            unpaidPaise: inst.unpaidPaise,
            kind,
            message,
          });
        }
      }
    }

    const totalFeePaise = accounts.reduce((s, a) => s + a.totalFeePaise, 0);
    const totalPaidPaise = accounts.reduce((s, a) => s + a.paidPaise, 0);
    const totalOutstandingPaise = accounts.reduce((s, a) => s + a.outstandingPaise, 0);

    return {
      todayIst,
      summary: {
        totalFeePaise,
        totalPaidPaise,
        totalOutstandingPaise,
      },
      activeWarnings,
      reminders: reminders.map((r) => ({
        id: r.id,
        feeAccountId: r.feeAccountId,
        instalmentId: r.instalmentId,
        triggerKind: r.triggerKind,
        triggerDateIst: r.triggerDateIst,
        dueDate: r.dueDate,
        unpaidPaise: r.unpaidPaise,
        message: r.message,
        createdAt: r.createdAt.toISOString(),
      })),
      accounts,
    };
  }
}

export function feeRoutes(deps: AppDeps): RouteDef[] {
  const svc = new FeesService(deps.prisma);

  return [
    // Admin-only Institute Settings (D-31c, D-36)
    {
      method: 'get',
      path: '/admin/settings',
      access: ADMIN_ONLY,
      handler: async (_req, res) => {
        const settings = await svc.getOrEnsureSettings();
        sendOk(res, settings);
      },
    },
    {
      method: 'put',
      path: '/admin/settings',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateSettingsSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id };
        const updated = await svc.updateSettings(actor, body, auditContext(req));
        sendOk(res, updated, { message: 'Institute settings updated.' });
      },
    },

    // Admin-only Course Fee Plan configuration
    {
      method: 'put',
      path: '/admin/courses/:courseId/fee-plan',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = upsertFeePlanSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id };
        const plan = await svc.upsertCourseFeePlan(
          actor,
          idParam(req.params.courseId, 'Course'),
          body,
          auditContext(req),
        );
        sendOk(res, plan, { message: 'Course fee plan saved.' });
      },
    },

    // Admin & Manager read course fee plans & student fee eligibility
    {
      method: 'get',
      path: '/fees/plans',
      access: ADMIN_OR_MANAGER,
      handler: async (_req, res) => {
        const plans = await svc.listCourseFeePlans();
        sendOk(res, plans);
      },
    },
    {
      method: 'get',
      path: '/fees/students',
      access: ADMIN_OR_MANAGER,
      handler: async (_req, res) => {
        const students = await svc.listStudentsForFees();
        sendOk(res, students);
      },
    },

    // Admin-only create fee account & edit instalments
    {
      method: 'post',
      path: '/admin/fees/accounts',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createFeeAccountSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id };
        const created = await svc.createFeeAccount(actor, body, auditContext(req));
        sendOk(res, created, { status: 201, message: 'Fee account created.' });
      },
    },
    {
      method: 'put',
      path: '/admin/fees/accounts/:accountId/instalments',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateInstalmentsSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id };
        const updated = await svc.updateInstalments(
          actor,
          idParam(req.params.accountId, 'Fee account'),
          body,
          auditContext(req),
        );
        sendOk(res, updated, { message: 'Instalment schedule updated.' });
      },
    },

    // Admin & Manager view fee accounts, due/overdue lists & record payments
    {
      method: 'get',
      path: '/fees/accounts',
      access: ADMIN_OR_MANAGER,
      handler: async (req, res) => {
        const todayIst =
          typeof req.query.todayIst === 'string' && ymdRegex.test(req.query.todayIst)
            ? req.query.todayIst
            : undefined;
        const items = await svc.listFeeAccounts(todayIst);
        sendOk(res, items);
      },
    },
    {
      method: 'get',
      path: '/fees/accounts/:accountId',
      access: ADMIN_OR_MANAGER,
      handler: async (req, res) => {
        const todayIst =
          typeof req.query.todayIst === 'string' && ymdRegex.test(req.query.todayIst)
            ? req.query.todayIst
            : undefined;
        const item = await svc.getFeeAccountDetail(
          idParam(req.params.accountId, 'Fee account'),
          todayIst,
        );
        sendOk(res, item);
      },
    },
    {
      method: 'get',
      path: '/fees/lists',
      access: ADMIN_OR_MANAGER,
      handler: async (req, res) => {
        const todayIst =
          typeof req.query.todayIst === 'string' && ymdRegex.test(req.query.todayIst)
            ? req.query.todayIst
            : undefined;
        const lists = await svc.getFollowUpLists(todayIst);
        sendOk(res, lists);
      },
    },
    {
      method: 'post',
      path: '/fees/accounts/:accountId/payments',
      access: ADMIN_OR_MANAGER,
      handler: async (req, res) => {
        const body = recordPaymentSchema.parse(req.body);
        const { user } = authOf(req);
        const todayIstOverride =
          typeof req.query.todayIst === 'string' && ymdRegex.test(req.query.todayIst)
            ? req.query.todayIst
            : undefined;
        const result = await svc.recordPayment(
          user,
          actorOf(req),
          idParam(req.params.accountId, 'Fee account'),
          body,
          req.get('Idempotency-Key') ?? undefined,
          auditContext(req),
          todayIstOverride,
        );
        sendOk(res, result, {
          status: result.replayed ? 200 : 201,
          message: result.replayed
            ? 'Payment already recorded (idempotent replay).'
            : 'Payment recorded and receipt issued.',
        });
      },
    },

    // Admin-only payment reversal
    {
      method: 'post',
      path: '/admin/fees/payments/:paymentId/reverse',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = reversePaymentSchema.parse(req.body);
        const { user } = authOf(req);
        const updated = await svc.reversePayment(
          user,
          actorOf(req),
          idParam(req.params.paymentId, 'Payment'),
          body,
          auditContext(req),
        );
        sendOk(res, updated, { message: 'Payment reversed and receipt marked REVERSED.' });
      },
    },

    // Receipt view & printable data (Admin, Manager, and Student for own receipt only)
    {
      method: 'get',
      path: '/fees/receipts/:receiptId',
      access: RECEIPT_VIEWERS,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const receipt = await svc.getReceiptForViewer(
          user,
          idParam(req.params.receiptId, 'Receipt'),
        );
        sendOk(res, receipt);
      },
    },

    // Student own fee accounts, reminders, and receipts
    {
      method: 'get',
      path: '/student/fees',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const todayIst =
          typeof req.query.todayIst === 'string' && ymdRegex.test(req.query.todayIst)
            ? req.query.todayIst
            : undefined;
        const data = await svc.getStudentFeesView(user, todayIst);
        sendOk(res, data);
      },
    },
  ];
}
