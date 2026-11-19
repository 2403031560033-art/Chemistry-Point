# CoachingOS — Phase Status

| Phase | Goal | Status | Date | Evidence |
|---|---|---|---|---|
| 0 | Audit and plan | **COMPLETE & APPROVED** | 2026-11-18 | `docs/CURRENT_STATE_AUDIT.md`, `IMPLEMENTATION_PLAN.md`, `TECHNICAL_GAPS.md`, `SECURITY_AUDIT.md`, `DECISIONS_REQUIRED.md` |
| 1 | Foundation, login, roles, permissions | **COMPLETE & ACCEPTED** | 2026-11-18 | 25 backend tests + 5 frontend tests + 1 Playwright E2E test passing |
| 2 | Students, teachers, subjects, courses, batches, enrolments | **COMPLETE & VERIFIED (awaiting Phase 3 approval)** | 2026-11-19 | 31 backend tests (25 Phase 1 + 6 Phase 2) + 8 frontend tests (5 Phase 1 + 3 Phase 2) + 1 full Playwright E2E journey passing; lint, typecheck & build passing; 3 Prisma migrations applied |
| 3 | Schedule, notes, study material (Supabase) | NOT STARTED (blocked on D-12, D-13, D-17, D-21, D-22, D-23, D-24, D-38, D-41) | | |
| 4 | YouTube Live, join records, recordings | NOT STARTED | | |
| 5 | Attendance, tests, quizzes, results | NOT STARTED | | |
| 6 | Fees, manual payments, receipts, reminders | NOT STARTED | | |
| 7 | Check-in, planner, Ranker, feedback | NOT STARTED | | |
| 8 | Notifications, reports, security, testing, deployment | NOT STARTED | | |

---

## Phase 2 Report (2026-11-19)

### 1. What was reused vs built
- **Reused from Phase 1:** Express 5 app factory, declarative `RouteDef` & `registerRoutes` pipeline, JWT + live database session authentication middleware, Argon2id password hashing, Pino redaction logger, `AuditLog` immutability trigger, and React/Tailwind portal shells.
- **Built in Phase 2:**
  - **Database schema & migration:** `20261119000000_phase2_academic_core` adding `Subject`, `TeacherProfile`, `StudentProfile`, `Course`, `Batch`, `BatchCourse`, `BatchTeacher`, `Enrolment`, and the partial unique index `Enrolment_student_batch_active_key` (`WHERE status = 'ACTIVE'`).
  - **Backend modules:**
    - `backend/src/modules/subjects/subjects.routes.ts` (Admin Subjects CRUD)
    - `backend/src/modules/courses/courses.routes.ts` (Admin Courses CRUD, status transitions, subject validation)
    - `backend/src/modules/teachers/teachers.routes.ts` (Admin Teachers CRUD, single-subject profile, batch assignment)
    - `backend/src/modules/batches/batches.routes.ts` (Admin Batches CRUD, `NORMAL`/`RANKER` types, no capacity limit, teacher & course linking, student enrolment)
    - `backend/src/modules/students/students.routes.ts` (Admin Students CRUD, guardian profile, multi-batch active enrolments, atomic batch transfer with date & reason, derived courses)
    - `backend/src/modules/academic-portal/portal.routes.ts` (Teacher & Student scoped endpoints)
    - `backend/src/policy/index.ts` (batch & course ownership assertions)
    - `PATCH /api/v1/auth/profile` in `backend/src/modules/auth/` (self phone edit for Students & Teachers, D-40)
  - **Frontend views (following mockup navigation, D-30):**
    - Admin: `AdminCoursesPage.tsx` (Courses + nested Subjects manager), `AdminBatchesPage.tsx`, `AdminTeachersPage.tsx`, `AdminStudentsPage.tsx`, updated `AdminOverviewPage.tsx` and `AdminShell.tsx`
    - Teacher: `TeacherAcademicPages.tsx` (`My batches`, `My students`, `My courses`), updated `TeacherDashboardPage.tsx` and `TeacherShell.tsx`
    - Student: `StudentCoursesPage.tsx` (enrolled Normal/Ranker batches + derived courses), updated `StudentHomePage.tsx` and `StudentShell.tsx`
    - All roles: self phone editing in `ProfileSettingsPage.tsx` (D-40)

### 2. Tables, constraints & indexes added in Phase 2
- `Subject`: `id` (UUID PK), `name`, `nameNormalized` (`UNIQUE`), `status` (`ACTIVE`/`INACTIVE`/`ARCHIVED`). Index: `(status)`.
- `TeacherProfile`: `userId` (UUID PK & FK → `User.id` CASCADE), `subjectId` (FK → `Subject.id` RESTRICT), `qualification?`. Index: `(subjectId)`.
- `StudentProfile`: `userId` (UUID PK & FK → `User.id` CASCADE), `guardianName?`, `guardianPhone?`, `dateOfJoining?`, `notes?`.
- `Course`: `id` (UUID PK), `title`, `subjectId` (FK → `Subject.id` RESTRICT), `description?`, `status` (`ACTIVE`/`INACTIVE`/`COMPLETED`/`ARCHIVED`), `createdById?`. Indexes: `(subjectId, status)`, `(status)`.
- `Batch`: `id` (UUID PK), `name`, `code`, `codeNormalized` (`UNIQUE`), `description?`, `academicYear?`, `startDate?`, `endDate?`, `type` (`NORMAL`/`RANKER`), `status` (`ACTIVE`/`INACTIVE`/`COMPLETED`/`ARCHIVED`), `createdById?`. Index: `(status, type)`.
- `BatchCourse`: PK `(batchId, courseId)`, FKs → `Batch.id`, `Course.id`. Index: `(courseId)`.
- `BatchTeacher`: PK `(batchId, teacherUserId)`, FKs → `Batch.id`, `User.id`, `assignedById?`, `assignedAt`. Index: `(teacherUserId)`.
- `Enrolment`: `id` (UUID PK), `studentUserId` (FK → `User.id`), `batchId` (FK → `Batch.id`), `status` (`ACTIVE`/`COMPLETED`/`DROPPED`), `startDate`, `endDate?`, `reason?`, `endedReason?`, `assignedById?`, `endedById?`. Indexes: `(studentUserId, status)`, `(batchId, status)`, plus partial unique index `Enrolment_student_batch_active_key` on `("studentUserId", "batchId") WHERE "status" = 'ACTIVE'`.

### 3. Quality gates — exact commands & real results
- `npm run db:generate && npm run db:migrate` → **PASS** (`20261119000000_phase2_academic_core` applied on `coachingos_dev`, `coachingos_test`, `coachingos_e2e`)
- `npm run lint` → **PASS** (`0` errors, `0` warnings across backend and frontend)
- `npm run typecheck` → **PASS** (`tsc --noEmit` clean in both workspaces)
- `npm test` → **PASS**
  - Backend: `test/phase1.test.ts` (**25 passed**) + `test/phase2.test.ts` (**6 passed**) = **31 passed (31)** in `31.12s`
  - Frontend: `src/test/phase1.test.tsx` (**5 passed**) + `src/test/phase2.test.tsx` (**3 passed**) = **8 passed (8)** in `8.47s`
- `npm run build` → **PASS** (backend TypeScript build + Vite production bundle built in `3.71s`)
- `npm run test:e2e` → **PASS** (`frontend/e2e/phase1.spec.ts`: **1 passed in 27.8s** — Admin bootstrap → forced password change → create Subject, Course, Batch, Teacher & Student → Teacher signs in & sees assigned Batch/Student → Student signs in & sees enrolled Batch/derived Course → Student denied `/admin` with 403 → Admin password reset immediately logs Student out)

### 4. Known bugs, open decisions, credentials & remaining work
- **Known bugs:** None.
- **Open decisions before Phase 3 (`docs/DECISIONS_REQUIRED.md` §D):** D-12, D-13, D-17, D-21, D-22, D-23, D-24, D-38, D-41.
- **Credentials needed for Phase 3:** Supabase project URL (`SUPABASE_URL`), backend service-role key (`SUPABASE_SERVICE_ROLE_KEY`), and private bucket name (`SUPABASE_BUCKET_MATERIALS`). If not provided yet, Phase 3 will build a safe storage boundary and mark live Supabase checks `BLOCKED` per Global Rules.
- **Remaining work:** Phases 3–8.
