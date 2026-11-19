import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { Policy } from '../../policy/index.js';
import { batchDetailInclude, toBatchDto } from '../batches/batches.routes.js';
import { studentDetailInclude, toStudentDto } from '../students/students.routes.js';
import { uuidParam } from '../users/users.schemas.js';

const TEACHER_ONLY = access(['TEACHER']);
const STUDENT_ONLY = access(['STUDENT']);

const teacherStudentQuery = z.object({
  batchId: z.string().uuid().optional(),
  q: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v ? v : undefined)),
});

function idParam(raw: unknown, label = 'Resource not found.'): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound(label);
  return parsed.data;
}

export function portalAcademicRoutes(deps: AppDeps): RouteDef[] {
  const { prisma } = deps;

  return [
    // =========================================================================
    // TEACHER PORTAL SCOPED ENDPOINTS (D-08)
    // =========================================================================
    {
      method: 'get',
      path: '/teacher/batches',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const batches = await prisma.batch.findMany({
          where: {
            status: { not: 'ARCHIVED' },
            batchTeachers: { some: { teacherUserId: user.id } },
          },
          include: batchDetailInclude,
          orderBy: [{ createdAt: 'desc' }],
        });
        sendOk(res, batches.map(toBatchDto));
      },
    },
    {
      method: 'get',
      path: '/teacher/batches/:id',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const batchId = idParam(req.params.id, 'Batch not found.');
        await Policy.assertTeacherAssignedToBatch(prisma, user, batchId);
        const batch = await prisma.batch.findUnique({
          where: { id: batchId },
          include: batchDetailInclude,
        });
        if (!batch) throw notFound('Batch not found.');
        sendOk(res, toBatchDto(batch));
      },
    },
    {
      method: 'get',
      path: '/teacher/students',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const q = teacherStudentQuery.parse(req.query);

        if (q.batchId) {
          await Policy.assertTeacherAssignedToBatch(prisma, user, q.batchId);
        }

        const students = await prisma.user.findMany({
          where: {
            role: 'STUDENT',
            status: { not: 'ARCHIVED' },
            enrolments: {
              some: {
                ...(q.batchId ? { batchId: q.batchId } : {}),
                batch: {
                  status: { not: 'ARCHIVED' },
                  batchTeachers: { some: { teacherUserId: user.id } },
                },
              },
            },
            ...(q.q
              ? {
                  OR: [
                    { loginIdNormalized: { contains: q.q.toLowerCase() } },
                    { name: { contains: q.q, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          include: studentDetailInclude,
          orderBy: [{ name: 'asc' }],
        });

        // Scope the returned enrolment history/batches on each student to only the teacher's assigned batches
        const assignedBatchRows = await prisma.batchTeacher.findMany({
          where: { teacherUserId: user.id },
          select: { batchId: true },
        });
        const assignedSet = new Set(assignedBatchRows.map((r) => r.batchId));

        const scoped = students.map((s) => {
          const dto = toStudentDto(s);
          return {
            ...dto,
            activeBatches: dto.activeBatches.filter((b) => assignedSet.has(b.batchId)),
            enrolmentHistory: dto.enrolmentHistory.filter((e) => assignedSet.has(e.batchId)),
          };
        });

        sendOk(res, scoped);
      },
    },
    {
      method: 'get',
      path: '/teacher/students/:id',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const studentId = idParam(req.params.id, 'Student not found.');
        await Policy.assertTeacherCanViewStudent(prisma, user, studentId);

        const student = await prisma.user.findFirst({
          where: { id: studentId, role: 'STUDENT' },
          include: studentDetailInclude,
        });
        if (!student) throw notFound('Student not found.');

        const assignedBatchRows = await prisma.batchTeacher.findMany({
          where: { teacherUserId: user.id },
          select: { batchId: true },
        });
        const assignedSet = new Set(assignedBatchRows.map((r) => r.batchId));
        const dto = toStudentDto(student);
        sendOk(res, {
          ...dto,
          activeBatches: dto.activeBatches.filter((b) => assignedSet.has(b.batchId)),
          enrolmentHistory: dto.enrolmentHistory.filter((e) => assignedSet.has(e.batchId)),
        });
      },
    },
    {
      method: 'get',
      path: '/teacher/courses',
      access: TEACHER_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const courses = await prisma.course.findMany({
          where: {
            status: { not: 'ARCHIVED' },
            batchCourses: {
              some: {
                batch: {
                  status: { not: 'ARCHIVED' },
                  batchTeachers: { some: { teacherUserId: user.id } },
                },
              },
            },
          },
          include: {
            subject: true,
            batchCourses: {
              where: {
                batch: {
                  status: { not: 'ARCHIVED' },
                  batchTeachers: { some: { teacherUserId: user.id } },
                },
              },
              include: {
                batch: { select: { id: true, name: true, code: true, type: true, status: true } },
              },
            },
          },
          orderBy: [{ title: 'asc' }],
        });

        sendOk(
          res,
          courses.map((c) => ({
            id: c.id,
            title: c.title,
            description: c.description,
            status: c.status,
            subject: { id: c.subject.id, name: c.subject.name, status: c.subject.status },
            batches: c.batchCourses.map((bc) => bc.batch),
          })),
        );
      },
    },

    // =========================================================================
    // STUDENT PORTAL SCOPED ENDPOINTS (D-07, D-09, D-10)
    // =========================================================================
    {
      method: 'get',
      path: '/student/batches',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const enrolments = await prisma.enrolment.findMany({
          where: {
            studentUserId: user.id,
            status: 'ACTIVE',
            batch: { status: { not: 'ARCHIVED' } },
          },
          include: {
            batch: {
              include: {
                batchCourses: {
                  include: { course: { include: { subject: true } } },
                },
                batchTeachers: {
                  include: {
                    teacher: {
                      select: {
                        id: true,
                        name: true,
                        status: true,
                        teacherProfile: { include: { subject: true } },
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: [{ createdAt: 'desc' }],
        });

        sendOk(
          res,
          enrolments.map((e) => ({
            enrolmentId: e.id,
            enrolmentStatus: e.status,
            startDate: e.startDate.toISOString().slice(0, 10),
            id: e.batch.id,
            name: e.batch.name,
            code: e.batch.code,
            type: e.batch.type,
            status: e.batch.status,
            academicYear: e.batch.academicYear,
            description: e.batch.description,
            courses: e.batch.batchCourses
              .filter((bc) => bc.course.status !== 'ARCHIVED')
              .map((bc) => ({
                id: bc.course.id,
                title: bc.course.title,
                description: bc.course.description,
                status: bc.course.status,
                subject: { id: bc.course.subject.id, name: bc.course.subject.name },
              })),
            teachers: e.batch.batchTeachers
              .filter((bt) => bt.teacher.status !== 'ARCHIVED')
              .map((bt) => ({
                id: bt.teacher.id,
                name: bt.teacher.name,
                subject: bt.teacher.teacherProfile
                  ? {
                      id: bt.teacher.teacherProfile.subject.id,
                      name: bt.teacher.teacherProfile.subject.name,
                    }
                  : null,
              })),
          })),
        );
      },
    },
    {
      method: 'get',
      path: '/student/batches/:id',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const batchId = idParam(req.params.id, 'Batch not found.');
        await Policy.assertStudentEnrolledInBatch(prisma, user, batchId);

        const batch = await prisma.batch.findUnique({
          where: { id: batchId },
          include: {
            batchCourses: {
              include: { course: { include: { subject: true } } },
            },
            batchTeachers: {
              include: {
                teacher: {
                  select: {
                    id: true,
                    name: true,
                    status: true,
                    teacherProfile: { include: { subject: true } },
                  },
                },
              },
            },
          },
        });
        if (!batch) throw notFound('Batch not found.');

        sendOk(res, {
          id: batch.id,
          name: batch.name,
          code: batch.code,
          type: batch.type,
          status: batch.status,
          academicYear: batch.academicYear,
          description: batch.description,
          courses: batch.batchCourses
            .filter((bc) => bc.course.status !== 'ARCHIVED')
            .map((bc) => ({
              id: bc.course.id,
              title: bc.course.title,
              description: bc.course.description,
              status: bc.course.status,
              subject: { id: bc.course.subject.id, name: bc.course.subject.name },
            })),
          teachers: batch.batchTeachers
            .filter((bt) => bt.teacher.status !== 'ARCHIVED')
            .map((bt) => ({
              id: bt.teacher.id,
              name: bt.teacher.name,
              subject: bt.teacher.teacherProfile
                ? {
                    id: bt.teacher.teacherProfile.subject.id,
                    name: bt.teacher.teacherProfile.subject.name,
                  }
                : null,
            })),
        });
      },
    },
    {
      method: 'get',
      path: '/student/courses',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const student = await prisma.user.findUniqueOrThrow({
          where: { id: user.id },
          include: studentDetailInclude,
        });
        sendOk(res, toStudentDto(student).derivedCourses);
      },
    },
    {
      method: 'get',
      path: '/student/courses/:id',
      access: STUDENT_ONLY,
      handler: async (req, res) => {
        const { user } = authOf(req);
        const courseId = idParam(req.params.id, 'Course not found.');
        await Policy.assertStudentCanViewCourse(prisma, user, courseId);

        const course = await prisma.course.findUnique({
          where: { id: courseId },
          include: { subject: true },
        });
        if (!course) throw notFound('Course not found.');
        sendOk(res, {
          id: course.id,
          title: course.title,
          description: course.description,
          status: course.status,
          subject: { id: course.subject.id, name: course.subject.name },
        });
      },
    },
  ];
}
