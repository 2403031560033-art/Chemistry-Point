import type { PrismaClient, Role } from '@prisma/client';
import { forbidden } from '../lib/errors.js';
import { ALL_ROLES, PUBLIC, access, type Access } from '../http/route.js';

export { ALL_ROLES, PUBLIC, access, type Access };

/**
 * Central RBAC and ownership policy (Phases 1 & 2).
 *
 * - ADMIN: full institute access.
 * - TEACHER (D-08): sees only batches they are assigned to (`BatchTeacher`), all students enrolled in those batches,
 *   and courses linked to those batches (`BatchCourse`).
 * - STUDENT (D-07, D-10): sees only their own profile, their own active enrolments/batches, and courses linked to their active batches.
 *
 * Deny by default: any check that is not explicitly permitted throws 403 FORBIDDEN.
 */
export const Policy = {
  adminOnly: access(['ADMIN']),
  teacherOnly: access(['TEACHER']),
  studentOnly: access(['STUDENT']),
  allAuthenticated: access(ALL_ROLES),
  allowedBeforePasswordChange: access(ALL_ROLES, { allowDuringPasswordChange: true }),

  /** Check that the caller has one of the permitted roles. */
  assertRole(actorRole: Role, allowed: readonly Role[]): void {
    if (!allowed.includes(actorRole)) {
      throw forbidden();
    }
  },

  /**
   * Own-record check: a non-admin user may access a user-scoped resource only if it belongs to them.
   * Admins have institute-wide access.
   */
  assertSelfOrAdmin(actor: { id: string; role: Role }, ownerUserId: string): void {
    if (actor.role === 'ADMIN') return;
    if (actor.id !== ownerUserId) {
      throw forbidden();
    }
  },

  /** Strict self-only check (even for admins, e.g. revoking own session via /auth/sessions/:id). */
  assertSelf(actorId: string, ownerUserId: string): void {
    if (actorId !== ownerUserId) {
      throw forbidden();
    }
  },

  /**
   * D-08: Assert that a teacher is assigned to the given batch (and the batch is not ARCHIVED).
   * Admins are always permitted.
   */
  async assertTeacherAssignedToBatch(
    prisma: PrismaClient,
    actor: { id: string; role: Role },
    batchId: string,
  ): Promise<void> {
    if (actor.role === 'ADMIN') return;
    if (actor.role !== 'TEACHER') throw forbidden();
    const link = await prisma.batchTeacher.findUnique({
      where: { batchId_teacherUserId: { batchId, teacherUserId: actor.id } },
      include: { batch: { select: { status: true } } },
    });
    if (!link || link.batch.status === 'ARCHIVED') {
      throw forbidden('You are not assigned to this batch.');
    }
  },

  /**
   * D-08: Assert that a teacher can view a student because the student has an enrolment
   * in at least one non-archived batch assigned to that teacher.
   */
  async assertTeacherCanViewStudent(
    prisma: PrismaClient,
    actor: { id: string; role: Role },
    studentUserId: string,
  ): Promise<void> {
    if (actor.role === 'ADMIN') return;
    if (actor.role !== 'TEACHER') throw forbidden();
    const shared = await prisma.enrolment.findFirst({
      where: {
        studentUserId,
        student: { role: 'STUDENT', status: { not: 'ARCHIVED' } },
        batch: {
          status: { not: 'ARCHIVED' },
          batchTeachers: { some: { teacherUserId: actor.id } },
        },
      },
      select: { id: true },
    });
    if (!shared) {
      throw forbidden('You do not have access to this student.');
    }
  },

  /**
   * D-07 & D-10: Assert that a student has an ACTIVE enrolment in the given non-archived batch.
   */
  async assertStudentEnrolledInBatch(
    prisma: PrismaClient,
    actor: { id: string; role: Role },
    batchId: string,
  ): Promise<void> {
    if (actor.role === 'ADMIN') return;
    if (actor.role !== 'STUDENT') throw forbidden();
    const enrolment = await prisma.enrolment.findFirst({
      where: {
        studentUserId: actor.id,
        batchId,
        status: 'ACTIVE',
        batch: { status: { not: 'ARCHIVED' } },
      },
      select: { id: true },
    });
    if (!enrolment) {
      throw forbidden('You are not enrolled in this batch.');
    }
  },

  /**
   * D-07 & D-10: Assert that a student can view a course because it is linked to at least one
   * non-archived batch in which the student holds an ACTIVE enrolment.
   */
  async assertStudentCanViewCourse(
    prisma: PrismaClient,
    actor: { id: string; role: Role },
    courseId: string,
  ): Promise<void> {
    if (actor.role === 'ADMIN') return;
    if (actor.role !== 'STUDENT') throw forbidden();
    const linked = await prisma.batchCourse.findFirst({
      where: {
        courseId,
        course: { status: { not: 'ARCHIVED' } },
        batch: {
          status: { not: 'ARCHIVED' },
          enrolments: {
            some: {
              studentUserId: actor.id,
              status: 'ACTIVE',
            },
          },
        },
      },
      select: { courseId: true },
    });
    if (!linked) {
      throw forbidden('You do not have access to this course.');
    }
  },
} as const;
