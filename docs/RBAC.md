# CoachingOS — RBAC & Session Policy (Phases 1 & 2)

## 1. Roles
- `ADMIN` — full institute control; creates and manages all accounts, subjects, courses, batches and enrolments (D-18, D-19, D-39).
- `TEACHER` — has ONE subject on their profile; assigned to batches by Admin. Sees **only batches they are assigned to, all students of those batches, and courses linked to those batches** (D-08). Cannot create or edit courses or batches (D-19). Can change own password and phone only (D-40).
- `STUDENT` — sees **only their own profile, their own active batch enrolments (including Ranker Batch if enrolled), and courses derived from those active batches** (D-07, D-09, D-10, D-33). Can change own password and phone only (D-40).

## 2. Central policy helpers (`backend/src/policy/index.ts`)
- `Policy.assertRole(actorRole, allowed)`
- `Policy.assertSelfOrAdmin(actor, ownerUserId)`
- `Policy.assertSelf(actorId, ownerUserId)`
- `Policy.assertTeacherAssignedToBatch(prisma, actor, batchId)` — verifies `BatchTeacher` row exists and batch is not `ARCHIVED`; throws `403 FORBIDDEN` otherwise.
- `Policy.assertTeacherCanViewStudent(prisma, actor, studentUserId)` — verifies the student has an enrolment in at least one non-archived batch assigned to the teacher; throws `403 FORBIDDEN` otherwise.
- `Policy.assertStudentEnrolledInBatch(prisma, actor, batchId)` — verifies an `ACTIVE` `Enrolment` exists for the student in the non-archived batch; throws `403 FORBIDDEN` otherwise.
- `Policy.assertStudentCanViewCourse(prisma, actor, courseId)` — verifies the course is linked (`BatchCourse`) to at least one non-archived batch in which the student holds an `ACTIVE` `Enrolment`; throws `403 FORBIDDEN` otherwise.
