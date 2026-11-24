import {
  Prisma,
  type AttendanceStatus,
  type PrismaClient,
  type Role,
} from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { buildCsv } from '../../lib/csv.js';
import { ErrorCode, badRequest, forbidden, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { getIstDayBoundsUtc } from '../../lib/time.js';
import { Policy } from '../../policy/index.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { uuidParam } from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);
const TEACHER_ONLY = access(['TEACHER']);
const STUDENT_ONLY = access(['STUDENT']);

/**
 * Single documented constant for the teacher attendance correction window (in days from the class scheduledStart).
 * - Applies ONLY to `TEACHER` accounts (teachers can correct already-saved attendance for up to 7 days after the class).
 * - `ADMIN` has NO time limit and can correct attendance at any time with a mandatory reason.
 */
export const TEACHER_ATTENDANCE_CORRECTION_WINDOW_DAYS = 7;

function assertTeacherWithinCorrectionWindow(actorRole: Role, scheduledStart: Date): void {
  if (actorRole !== 'TEACHER') return;
  const maxAgeMs = TEACHER_ATTENDANCE_CORRECTION_WINDOW_DAYS * 24 * 60 * 60_000;
  if (Date.now() - scheduledStart.getTime() > maxAgeMs) {
    throw forbidden(
      `Teachers can only correct saved attendance within ${TEACHER_ATTENDANCE_CORRECTION_WINDOW_DAYS} days of the class. Ask an Admin to make older corrections.`,
    );
  }
}

const attendanceStatusEnum = z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']);

const optionalNote = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().trim().max(500).nullable().optional(),
);

const saveAttendanceSchema = z
  .object({
    records: z
      .array(
        z
          .object({
            studentUserId: z.string().uuid('Invalid student ID.'),
            status: attendanceStatusEnum,
            note: optionalNote,
          })
          .strict(),
      )
      .min(1, 'At least one student attendance entry is required.')
      .max(500),
    correctionReason: optionalNote,
  })
  .strict();

const correctAttendanceSchema = z
  .object({
    status: attendanceStatusEnum,
    note: optionalNote,
    reason: z.string().trim().min(3, 'A correction reason (at least 3 characters) is required.').max(500),
  })
  .strict();

const isoDateParam = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.');

const exportCsvQuery = z.object({
  batchId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  from: isoDateParam.optional(),
  to: isoDateParam.optional(),
});

const studentAttendanceQuery = z.object({
  batchId: z.string().uuid().optional(),
});

/** Formats a UTC instant as an IST calendar date string (`YYYY-MM-DD`, UTC+05:30). */
function toIstDateYmd(date: Date): string {
  const istMs = date.getTime() + 330 * 60_000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/** Parses `YYYY-MM-DD` (IST) into UTC start-of-day (`00:00:00 IST`) or end-of-day (`23:59:59.999 IST`). */
function istYmdToUtcBound(ymd: string, endOfDay: boolean): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  const utcMidnight = Date.UTC(y!, m! - 1, d!, 0, 0, 0, 0);
  const istStartUtc = utcMidnight - 330 * 60_000;
  return new Date(endOfDay ? istStartUtc + 24 * 60 * 60_000 - 1 : istStartUtc);
}

export class AttendanceService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Returns eligible students whose enrolment covered the class IST date:
   * - Enrolment `startDate` <= class IST date (students enrolled AFTER the class date are excluded)
   * - Either currently ACTIVE (with no endDate or endDate >= class date) OR later COMPLETED/DROPPED
   *   with `endDate` >= class IST date (so past-class sheets retain transferred/dropped/completed students).
   * - Deduplicated by studentUserId.
   */
  private async getEligibleEnrolments(batchId: string, scheduledStart: Date) {
    const classYmd = toIstDateYmd(scheduledStart);
    const classDateCutoff = new Date(`${classYmd}T00:00:00.000Z`);

    const rawEnrolments = await this.prisma.enrolment.findMany({
      where: {
        batchId,
        startDate: { lte: classDateCutoff },
        OR: [
          { status: 'ACTIVE', endDate: null },
          { endDate: { gte: classDateCutoff } },
        ],
        student: { status: { not: 'ARCHIVED' } },
      },
      include: {
        student: { select: { id: true, loginId: true, name: true } },
      },
      orderBy: [{ student: { name: 'asc' } }, { student: { loginId: 'asc' } }],
    });

    const seen = new Set<string>();
    const enrolments = rawEnrolments.filter((e) => {
      if (seen.has(e.studentUserId)) return false;
      seen.add(e.studentUserId);
      return true;
    });

    return { classYmd, enrolments };
  }

  /**
   * Read-only attendance sheet for a class session (D-16c, D-16d, D-16e).
   * - LIVE classes (unsaved): pre-fills `suggestedStatus` from Phase 4 ClassJoin records
   *   (joined = PRESENT, not joined = ABSENT). Saves NOTHING to the DB.
   * - OFFLINE classes (unsaved): `suggestedStatus = null` (no pre-fill).
   */
  async getSheet(actor: { id: string; role: Role }, classId: string) {
    const cls = await this.prisma.classSession.findUnique({
      where: { id: classId },
      include: {
        batch: { select: { id: true, name: true, code: true, examTrack: true, type: true } },
        course: { select: { id: true, title: true } },
      },
    });
    if (!cls) throw notFound('Class session not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, cls.batchId);
    }

    const { classYmd, enrolments } = await this.getEligibleEnrolments(cls.batchId, cls.scheduledStart);

    const [existingRecords, joins] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: { classId },
        include: {
          markedBy: { select: { id: true, loginId: true, name: true } },
          updatedBy: { select: { id: true, loginId: true, name: true } },
          corrections: {
            include: {
              correctedBy: { select: { id: true, loginId: true, name: true } },
            },
            orderBy: [{ correctedAt: 'desc' }],
          },
        },
      }),
      cls.classType === 'LIVE'
        ? this.prisma.classJoin.findMany({
            where: { classId },
            select: { studentUserId: true, joinedAt: true },
          })
        : Promise.resolve([]),
    ]);

    const recordByStudent = new Map(existingRecords.map((r) => [r.studentUserId, r]));
    const joinByStudent = new Map(joins.map((j) => [j.studentUserId, j.joinedAt.toISOString()]));
    const isSaved = existingRecords.length > 0;
    const isPreFillSuggestion = !isSaved && cls.classType === 'LIVE';

    const rows = enrolments.map((e) => {
      const rec = recordByStudent.get(e.studentUserId) ?? null;
      const joinedAt = joinByStudent.get(e.studentUserId) ?? null;
      const suggestedStatus: AttendanceStatus | null =
        !rec && cls.classType === 'LIVE' ? (joinedAt ? 'PRESENT' : 'ABSENT') : null;

      return {
        studentUserId: e.studentUserId,
        loginId: e.student.loginId,
        name: e.student.name,
        enrolmentStartDate: e.startDate.toISOString().slice(0, 10),
        joinedAt,
        recordId: rec?.id ?? null,
        status: rec?.status ?? null,
        suggestedStatus,
        note: rec?.note ?? null,
        markedAt: rec?.markedAt.toISOString() ?? null,
        markedBy: rec?.markedBy ?? null,
        corrections: (rec?.corrections ?? []).map((c) => ({
          id: c.id,
          previousStatus: c.previousStatus,
          newStatus: c.newStatus,
          previousNote: c.previousNote,
          newNote: c.newNote,
          reason: c.reason,
          correctedBy: c.correctedBy,
          correctedAt: c.correctedAt.toISOString(),
        })),
      };
    });

    return {
      class: {
        id: cls.id,
        title: cls.title,
        classType: cls.classType,
        status: cls.status,
        scheduledStart: cls.scheduledStart.toISOString(),
        scheduledEnd: cls.scheduledEnd.toISOString(),
        classDateIst: classYmd,
        batch: cls.batch,
        course: cls.course,
      },
      isSaved,
      isPreFillSuggestion,
      rows,
    };
  }

  /**
   * Saves initial attendance or updates existing records for a class session.
   * - One record per (classId, studentUserId).
   * - Any modification to an already-saved record requires `correctionReason`,
   *   inserts an `AttendanceCorrection` row, and writes `ATTENDANCE_CORRECTED` to `AuditLog`.
   */
  async saveSheet(
    actor: AuditActor & { id: string; role: Role },
    classId: string,
    input: z.infer<typeof saveAttendanceSchema>,
    ctx: AuditContext,
  ) {
    const cls = await this.prisma.classSession.findUnique({ where: { id: classId } });
    if (!cls) throw notFound('Class session not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, cls.batchId);
    }

    const { enrolments } = await this.getEligibleEnrolments(cls.batchId, cls.scheduledStart);
    const eligibleIds = new Set(enrolments.map((e) => e.studentUserId));

    // Reject duplicate studentUserIds in the same payload
    const seen = new Set<string>();
    for (const item of input.records) {
      if (seen.has(item.studentUserId)) {
        throw badRequest(
          ErrorCode.VALIDATION_ERROR,
          'Duplicate student entry in attendance payload.',
        );
      }
      seen.add(item.studentUserId);
      if (!eligibleIds.has(item.studentUserId)) {
        throw badRequest(
          ErrorCode.INVALID_REFERENCE,
          'One or more students are not actively enrolled in this batch on or before the class date.',
        );
      }
    }

    const correctionReason = input.correctionReason?.trim() || null;

    await this.prisma.$transaction(async (tx) => {
      const existingRows = await tx.attendanceRecord.findMany({ where: { classId } });
      const existingMap = new Map(existingRows.map((r) => [r.studentUserId, r]));

      let createdCount = 0;
      let correctedCount = 0;

      for (const entry of input.records) {
        const nextNote = entry.note ?? null;
        const existing = existingMap.get(entry.studentUserId);

        if (!existing) {
          await tx.attendanceRecord.create({
            data: {
              classId,
              studentUserId: entry.studentUserId,
              status: entry.status,
              note: nextNote,
              markedById: actor.id,
            },
          });
          createdCount += 1;
        } else if (existing.status !== entry.status || (existing.note ?? null) !== nextNote) {
          assertTeacherWithinCorrectionWindow(actor.role, cls.scheduledStart);
          if (!correctionReason || correctionReason.length < 3) {
            throw badRequest(
              ErrorCode.VALIDATION_ERROR,
              'A correction reason (at least 3 characters) is required when changing saved attendance (D-16e).',
            );
          }

          await tx.attendanceRecord.update({
            where: { id: existing.id },
            data: {
              status: entry.status,
              note: nextNote,
              updatedById: actor.id,
            },
          });

          await tx.attendanceCorrection.create({
            data: {
              attendanceRecordId: existing.id,
              previousStatus: existing.status,
              newStatus: entry.status,
              previousNote: existing.note,
              newNote: nextNote,
              reason: correctionReason,
              correctedById: actor.id,
            },
          });

          await writeAudit(
            {
              actor,
              action: AuditAction.ATTENDANCE_CORRECTED,
              entityType: 'AttendanceRecord',
              entityId: existing.id,
              before: { status: existing.status, note: existing.note },
              after: { status: entry.status, note: nextNote },
              reason: correctionReason,
              context: ctx,
            },
            tx,
          );
          correctedCount += 1;
        }
      }

      if (createdCount > 0) {
        await writeAudit(
          {
            actor,
            action: AuditAction.ATTENDANCE_SAVED,
            entityType: 'ClassSession',
            entityId: classId,
            after: { createdCount, correctedCount },
            context: ctx,
          },
          tx,
        );
      }
    });

    return this.getSheet(actor, classId);
  }

  /**
   * Corrects a single saved attendance record with a mandatory reason,
   * preserving history in `AttendanceCorrection` and writing `ATTENDANCE_CORRECTED` to `AuditLog`.
   */
  async correctRecord(
    actor: AuditActor & { id: string; role: Role },
    recordId: string,
    input: z.infer<typeof correctAttendanceSchema>,
    ctx: AuditContext,
  ) {
    const existing = await this.prisma.attendanceRecord.findUnique({
      where: { id: recordId },
      include: { class: { select: { id: true, batchId: true, scheduledStart: true } } },
    });
    if (!existing) throw notFound('Attendance record not found.');

    if (actor.role === 'TEACHER') {
      await Policy.assertTeacherAssignedToBatch(this.prisma, actor, existing.class.batchId);
      assertTeacherWithinCorrectionWindow(actor.role, existing.class.scheduledStart);
    }

    const nextNote = input.note !== undefined ? input.note : existing.note;

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.attendanceRecord.update({
        where: { id: recordId },
        data: {
          status: input.status,
          note: nextNote,
          updatedById: actor.id,
        },
      });

      const correction = await tx.attendanceCorrection.create({
        data: {
          attendanceRecordId: recordId,
          previousStatus: existing.status,
          newStatus: input.status,
          previousNote: existing.note,
          newNote: nextNote,
          reason: input.reason,
          correctedById: actor.id,
        },
        include: {
          correctedBy: { select: { id: true, loginId: true, name: true } },
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.ATTENDANCE_CORRECTED,
          entityType: 'AttendanceRecord',
          entityId: recordId,
          before: { status: existing.status, note: existing.note },
          after: { status: input.status, note: nextNote },
          reason: input.reason,
          context: ctx,
        },
        tx,
      );

      return { row, correction };
    });

    return {
      id: updated.row.id,
      classId: updated.row.classId,
      studentUserId: updated.row.studentUserId,
      status: updated.row.status,
      note: updated.row.note,
      correction: {
        id: updated.correction.id,
        previousStatus: updated.correction.previousStatus,
        newStatus: updated.correction.newStatus,
        previousNote: updated.correction.previousNote,
        newNote: updated.correction.newNote,
        reason: updated.correction.reason,
        correctedBy: updated.correction.correctedBy,
        correctedAt: updated.correction.correctedAt.toISOString(),
      },
    };
  }

  /**
   * Server-side permission-scoped CSV export (D-16f).
   * - Teacher can export ONLY their assigned batches (`403` if querying an unassigned batch or class).
   * - Admin can export all batches.
   * - Escapes CSV formula injection (`=`, `+`, `-`, `@`).
   */
  async exportCsv(
    actor: AuditActor & { id: string; role: Role },
    q: z.infer<typeof exportCsvQuery>,
    ctx: AuditContext,
  ): Promise<string> {
    if (actor.role === 'TEACHER') {
      if (q.batchId) {
        await Policy.assertTeacherAssignedToBatch(this.prisma, actor, q.batchId);
      }
      if (q.classId) {
        const cls = await this.prisma.classSession.findUnique({
          where: { id: q.classId },
          select: { batchId: true },
        });
        if (!cls) throw notFound('Class session not found.');
        await Policy.assertTeacherAssignedToBatch(this.prisma, actor, cls.batchId);
      }
    }

    const scheduledStartFilter: Prisma.DateTimeFilter = {};
    if (q.from) scheduledStartFilter.gte = istYmdToUtcBound(q.from, false);
    if (q.to) scheduledStartFilter.lte = istYmdToUtcBound(q.to, true);

    const where: Prisma.AttendanceRecordWhereInput = {
      ...(q.classId ? { classId: q.classId } : {}),
      class: {
        ...(q.batchId ? { batchId: q.batchId } : {}),
        ...(q.from || q.to ? { scheduledStart: scheduledStartFilter } : {}),
        ...(actor.role === 'TEACHER'
          ? {
              batch: {
                status: { not: 'ARCHIVED' },
                batchTeachers: { some: { teacherUserId: actor.id } },
              },
            }
          : {}),
      },
    };

    const records = await this.prisma.attendanceRecord.findMany({
      where,
      include: {
        student: { select: { loginId: true, name: true } },
        markedBy: { select: { loginId: true, name: true } },
        class: {
          select: {
            title: true,
            classType: true,
            scheduledStart: true,
            batch: { select: { code: true, name: true, examTrack: true } },
            course: { select: { title: true } },
          },
        },
      },
      orderBy: [
        { class: { scheduledStart: 'asc' } },
        { student: { loginId: 'asc' } },
      ],
    });

    await writeAudit(
      {
        actor,
        action: AuditAction.ATTENDANCE_EXPORTED,
        entityType: 'AttendanceRecord',
        after: {
          rowCount: records.length,
          batchId: q.batchId ?? null,
          classId: q.classId ?? null,
          from: q.from ?? null,
          to: q.to ?? null,
        },
        context: ctx,
      },
      this.prisma,
    );

    const headers = [
      'Date (IST)',
      'Batch Code',
      'Batch Name',
      'Exam Track',
      'Course',
      'Class Title',
      'Class Type',
      'Student ID',
      'Student Name',
      'Status',
      'Note',
      'Marked By',
      'Marked At (UTC)',
    ];

    const rows = records.map((r) => [
      toIstDateYmd(r.class.scheduledStart),
      r.class.batch.code,
      r.class.batch.name,
      r.class.batch.examTrack,
      r.class.course.title,
      r.class.title,
      r.class.classType,
      r.student.loginId,
      r.student.name,
      r.status,
      r.note ?? '',
      `${r.markedBy.name} (${r.markedBy.loginId})`,
      r.markedAt.toISOString(),
    ]);

    return buildCsv(headers, rows);
  }

  /**
   * Student's own attendance list + simple attendance percentage per batch (D-16c).
   * Never returns any other student's data.
   */
  async getForStudent(
    student: { id: string; role: Role },
    q: z.infer<typeof studentAttendanceQuery>,
  ) {
    if (q.batchId) {
      const hasEnrolment = await this.prisma.enrolment.findFirst({
        where: {
          studentUserId: student.id,
          batchId: q.batchId,
          batch: { status: { not: 'ARCHIVED' } },
        },
        select: { id: true },
      });
      if (!hasEnrolment) {
        throw forbidden('You are not enrolled in this batch.');
      }
    }

    const enrolments = await this.prisma.enrolment.findMany({
      where: {
        studentUserId: student.id,
        batch: { status: { not: 'ARCHIVED' } },
        ...(q.batchId ? { batchId: q.batchId } : {}),
      },
      include: {
        batch: { select: { id: true, name: true, code: true, examTrack: true } },
      },
    });

    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        studentUserId: student.id,
        class: {
          ...(q.batchId ? { batchId: q.batchId } : {}),
          batch: {
            status: { not: 'ARCHIVED' },
            enrolments: {
              some: { studentUserId: student.id },
            },
          },
        },
      },
      include: {
        class: {
          select: {
            id: true,
            title: true,
            classType: true,
            scheduledStart: true,
            batch: { select: { id: true, name: true, code: true, examTrack: true } },
            course: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: [{ class: { scheduledStart: 'desc' } }],
    });

    const summaryMap = new Map<
      string,
      {
        batchId: string;
        batchName: string;
        batchCode: string;
        examTrack: string;
        totalClasses: number;
        presentCount: number;
        lateCount: number;
        excusedCount: number;
        absentCount: number;
      }
    >();

    for (const e of enrolments) {
      if (summaryMap.has(e.batch.id)) continue;
      summaryMap.set(e.batch.id, {
        batchId: e.batch.id,
        batchName: e.batch.name,
        batchCode: e.batch.code,
        examTrack: e.batch.examTrack,
        totalClasses: 0,
        presentCount: 0,
        lateCount: 0,
        excusedCount: 0,
        absentCount: 0,
      });
    }

    for (const r of records) {
      const s = summaryMap.get(r.class.batch.id);
      if (!s) continue;
      s.totalClasses += 1;
      if (r.status === 'PRESENT') s.presentCount += 1;
      else if (r.status === 'LATE') s.lateCount += 1;
      else if (r.status === 'EXCUSED') s.excusedCount += 1;
      else if (r.status === 'ABSENT') s.absentCount += 1;
    }

    const batchSummaries = [...summaryMap.values()].map((s) => ({
      ...s,
      attendancePercentage:
        s.totalClasses > 0
          ? Math.round(((s.presentCount + s.lateCount) / s.totalClasses) * 100)
          : null,
    }));

    return {
      todayIst: toIstDateYmd(getIstDayBoundsUtc(new Date(), 0).startUtc),
      batchSummaries,
      records: records.map((r) => ({
        id: r.id,
        classId: r.class.id,
        classTitle: r.class.title,
        classType: r.class.classType,
        scheduledStart: r.class.scheduledStart.toISOString(),
        batch: r.class.batch,
        course: r.class.course,
        status: r.status,
        note: r.note,
        markedAt: r.markedAt.toISOString(),
      })),
    };
  }
}

function idParam(raw: unknown, label = 'Resource'): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound(`${label} not found.`);
  return parsed.data;
}

export function attendanceRoutes(deps: AppDeps): RouteDef[] {
  const svc = new AttendanceService(deps.prisma);

  return [
    // Admin attendance routes
    {
      method: 'get',
      path: '/admin/classes/:id/attendance',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const sheet = await svc.getSheet(user, idParam(req.params.id, 'Class'));
        sendOk(res, sheet);
      },
    },
    {
      method: 'put',
      path: '/admin/classes/:id/attendance',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = saveAttendanceSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const sheet = await svc.saveSheet(actor, idParam(req.params.id, 'Class'), body, auditContext(req));
        sendOk(res, sheet, { message: 'Attendance saved.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/attendance/:recordId',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = correctAttendanceSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.correctRecord(
          actor,
          idParam(req.params.recordId, 'Attendance record'),
          body,
          auditContext(req),
        );
        sendOk(res, updated, { message: 'Attendance corrected.' });
      },
    },
    {
      method: 'get',
      path: '/admin/attendance/export.csv',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = exportCsvQuery.parse(req.query);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const csv = await svc.exportCsv(actor, q, auditContext(req));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="attendance-export.csv"');
        res.status(200).send(csv);
      },
    },

    // Teacher attendance routes (assigned batches only)
    {
      method: 'get',
      path: '/teacher/classes/:id/attendance',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const sheet = await svc.getSheet(user, idParam(req.params.id, 'Class'));
        sendOk(res, sheet);
      },
    },
    {
      method: 'put',
      path: '/teacher/classes/:id/attendance',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = saveAttendanceSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const sheet = await svc.saveSheet(actor, idParam(req.params.id, 'Class'), body, auditContext(req));
        sendOk(res, sheet, { message: 'Attendance saved.' });
      },
    },
    {
      method: 'patch',
      path: '/teacher/attendance/:recordId',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const body = correctAttendanceSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const updated = await svc.correctRecord(
          actor,
          idParam(req.params.recordId, 'Attendance record'),
          body,
          auditContext(req),
        );
        sendOk(res, updated, { message: 'Attendance corrected.' });
      },
    },
    {
      method: 'get',
      path: '/teacher/attendance/export.csv',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const q = exportCsvQuery.parse(req.query);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id, role: user.role };
        const csv = await svc.exportCsv(actor, q, auditContext(req));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="attendance-export.csv"');
        res.status(200).send(csv);
      },
    },

    // Student own attendance route
    {
      method: 'get',
      path: '/student/attendance',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const q = studentAttendanceQuery.parse(req.query);
        const { user } = authOf(req);
        const data = await svc.getForStudent(user, q);
        sendOk(res, data);
      },
    },
  ];
}
