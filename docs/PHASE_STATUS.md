# CoachingOS — Phase Status

| Phase | Goal | Status | Date | Evidence |
|---|---|---|---|---|
| 0 | Audit and plan | **COMPLETE & APPROVED** | 2026-11-18 | `docs/CURRENT_STATE_AUDIT.md`, `IMPLEMENTATION_PLAN.md`, `TECHNICAL_GAPS.md`, `SECURITY_AUDIT.md`, `DECISIONS_REQUIRED.md` |
| 1 | Foundation, login, roles, permissions | **COMPLETE & ACCEPTED** | 2026-11-18 | 25 backend tests + 5 frontend tests + 1 Playwright E2E test passing |
| 2 | Students, teachers, subjects, courses, batches, enrolments | **COMPLETE & ACCEPTED** | 2026-11-19 | 35 backend tests (25 Phase 1 + 10 Phase 2 including full permission matrix) + 8 frontend tests + 1 Playwright E2E test passing |
| 3 | Schedule, notes, study material (Supabase), recorded lectures | **COMPLETE & ACCEPTED (with Fixes 1–3 verified)** | 2026-11-20 | 42 backend tests + 11 frontend tests; replace-file failure-safety order fixed & verified |
| 4 | YouTube Live, join records, recordings | **COMPLETE & ACCEPTED** | 2026-11-20 | 47 backend tests (25 P1 + 10 P2 + 7 P3 + 5 P4) + 12 frontend tests + 1 Playwright E2E; `docs/KNOWN_LIMITS.md` created; 5 Prisma migrations applied |
| 5A | Attendance & Batch exam track (`BOARDS`/`JEE`/`NEET`) | **COMPLETE & ACCEPTED** | 2026-11-20 | 53 backend tests (incl. past-class transfer/drop/complete fix) + 14 frontend tests + Playwright E2E; 6 Prisma migrations applied |
| 5B | MCQ Tests, Quizzes & Results | **COMPLETE & ACCEPTED** | 2026-11-20 | 58 backend tests (25 P1 + 10 P2 + 7 P3 + 5 P4 + 6 P5A + 5 P5B) + 15 frontend tests + Playwright E2E; 7 Prisma migrations applied |
| 5C | Subjective (image-answer) tests & 60-day / 120-day cleanup job | **COMPLETE & ACCEPTED** | 2026-11-22 | 65 backend tests (+7 P5C incl. 60d/120d cleanup & live Supabase Storage check) + 16 frontend tests + Playwright E2E; 8 Prisma migrations applied |
| 6 | Fees, manual payments, receipts, reminders & Manager role | **COMPLETE & ACCEPTED (with Checks 1–4 verified)** | 2026-11-23 | 72 backend tests (+7 P6 covering paise split, row-locked concurrent payments, sequential FY receipts by creation date, DB append-only ledger & allocation triggers, Manager isolation, BullMQ schedulers, reminders & audit) + 18 frontend tests (+2 P6) + Playwright E2E; 10 Prisma migrations applied |
| 7A | Ranker Batch weekly planner, live progress, weekly report, candidates & teacher recommendations | **COMPLETE & ACCEPTED (with Checks 1–3 verified)** | 2026-11-24 | 83 backend tests (+11 P7A incl. mid-week past-day ignore & recommendation isolation) + 20 frontend tests (+2 P7A) + Playwright E2E; `docs/PLANNER.md` updated; 11 Prisma migrations applied |
| 7B | Feedback links & notifications | **COMPLETE & ACCEPTED** | 2026-11-24 | 90 backend tests (+7 P7B covering strict Google Forms URL validator, Admin-only management, 24h upcoming class/test notifications, idempotent BullMQ sweep & restart safety, no-marks result notifications, cross-student isolation, fee reminder notifications & 90d cleanup) + 22 frontend tests (+2 P7B) + Playwright E2E; 12 Prisma migrations applied |
| 8A | Reports (Fee collection, Attendance, Tests, People), sidebar polish & safe permanent delete | **COMPLETE & ACCEPTED** | 2026-11-24 | 94 backend tests (+4 P8A covering empty-DB reports, role isolation for Admin/Manager/Teacher/Student, fee/attendance/test/people report accuracy & IST date ranges, and safe permanent delete with record blockers, audit snapshot & permanent login-ID reservation) + 25 frontend tests (+3 P8A) + Playwright E2E; 13 Prisma migrations applied |
| 8B-1 | Security review and hardening (exhaustive 129-route permission matrix, IDOR suite, production env hardening, TRUST_PROXY, headers, strict query/UUID validation) | **COMPLETE & ACCEPTED (with production npm audit check verified)** | 2026-11-24 | 98 backend tests (+4 P8B-1 covering 129-route permission matrix, cross-entity IDOR suite, production config refusal of dev secrets/non-HTTPS origins, TRUST_PROXY rate-limit IP extraction, security headers & CSV formula escaping) + 25 frontend tests + Playwright E2E |
| 8B-2 | Load testing, backups, deployment readiness, documentation & handover | **COMPLETE & VERIFIED** | 2026-11-24 | 100 backend tests (+2 P8B-2 covering automated pg_dump `.sql.gz` backup, 14-daily / 8-weekly retention, temporary DB restore verification of row counts/ledger totals/append-only triggers, and staging demo seed safety guardrails) + 25 frontend tests + Playwright E2E (including browser CSP verification of `youtube-nocookie.com` embed, Supabase image/download, and unauthorized frame block) + 300-student API load test passing with 0 errors and `p95 < 500 ms`; 14 Prisma migrations applied |

---

## Phase 3 Report (2026-11-19)

### 1. What was reused vs built
- **Reused from Phases 1 & 2:** Express 5 app factory, declarative `RouteDef` & `registerRoutes` pipeline, JWT + live database session authentication middleware, `Policy.assertTeacherAssignedToBatch` & `Policy.assertStudentEnrolledInBatch`, Pino redaction logger, `AuditLog` immutability trigger, and React/Tailwind portal shells.
- **Built in Phase 3:**
  - **Database schema & migration:** `20261119000001_phase3_schedule_materials_lectures` adding enums `ClassType` (`LIVE`, `OFFLINE`) and `ClassStatus` (`SCHEDULED`, `LIVE`, `COMPLETED`, `CANCELLED`), and tables `ClassSession`, `StudyMaterial`, and `RecordedLecture`.
  - **Backend libraries & modules:**
    - `backend/src/lib/youtube.ts` — strict YouTube URL parser & 11-character video ID extractor (`extractYouTubeVideoId`, D-12)
    - `backend/src/lib/time.ts` — `Asia/Kolkata` (`IST`, `UTC+05:30`) date parsing and day boundary helpers (`getIstDayBoundsUtc`, `parseClassInstantUtc`)
    - `backend/src/lib/file-validation.ts` — binary magic-byte and container marker validator (`validateMaterialBuffer`) for `PDF`, `DOC/DOCX`, `PPT/PPTX`, `JPG`, `PNG` up to 25 MB (`26,214,400` bytes) (D-23, D-41)
    - `backend/src/lib/multipart.ts` — RFC 7578 `multipart/form-data` stream parser with a strict 25 MB ceiling
    - `backend/src/lib/supabase-storage.ts` — private Supabase Storage client (`SUPABASE_BUCKET_MATERIALS`) using `SUPABASE_SERVICE_ROLE_KEY` exclusively on the backend and generating 5-minute (`300s`) signed download URLs (D-21, D-22, D-24)
    - `backend/src/modules/classes/classes.routes.ts` — `/admin/classes`, `/teacher/classes`, `/student/schedule` with teacher/batch overlap conflict detection (`409 SCHEDULE_CONFLICT`) and Admin-only conflict override requiring a mandatory reason + `CLASS_CONFLICT_OVERRIDDEN` audit log (D-12, D-13, D-17, D-38)
    - `backend/src/modules/materials/materials.routes.ts` — `/admin/materials`, `/teacher/materials`, `/student/materials`, `POST .../:id/replace-file` (replaces without version history and writes `MATERIAL_FILE_REPLACED`), and `GET /api/v1/files/:id/access` (5-minute signed download URL after permission check)
    - `backend/src/modules/recorded-lectures/recorded-lectures.routes.ts` — `/admin/lectures`, `/teacher/lectures`, `/student/lectures` storing validated 11-char YouTube video IDs only (D-12)
  - **Frontend views (following mockup navigation, D-30):**
    - Admin: `AdminClassesPage.tsx` (`Classes` menu item — tabs for Class Schedule, Study Materials, and Recorded Lectures; Admin conflict override with reason), updated `AdminOverviewPage.tsx` and `AdminShell.tsx`
    - Teacher: `TeacherPhase3Pages.tsx` (`Live classes`, `Upload notes`, `Recorded lectures`), updated `TeacherDashboardPage.tsx` and `TeacherShell.tsx`
    - Student: `StudentSchedulePage.tsx` (`Schedule & Notes` — Today/Tomorrow classes in IST, signed 5-minute note downloads, and recorded lectures), updated `StudentHomePage.tsx` (`Tomorrow's class` card) and `StudentShell.tsx`

### 2. Tables, constraints & indexes added in Phase 3
- `ClassSession`: `id` (UUID PK), `batchId` (FK → `Batch.id`), `subjectId` (FK → `Subject.id`), `teacherUserId` (FK → `User.id`), `title`, `description?`, `classType` (`LIVE`/`OFFLINE`), `status` (`SCHEDULED`/`LIVE`/`COMPLETED`/`CANCELLED`), `isPublished` (`BOOLEAN`, default `false`), `scheduledStartAt`, `scheduledEndAt`, `youtubeVideoId?` (`VARCHAR(16)`), `roomLabel?`, `conflictOverrideReason?`, `createdById?`, timestamps. Indexes: `(batchId, scheduledStartAt)`, `(teacherUserId, scheduledStartAt)`, `(batchId, isPublished, scheduledStartAt)`.
- `StudyMaterial`: `id` (UUID PK), `batchId` (FK → `Batch.id`), `subjectId` (FK → `Subject.id`), `classSessionId?` (FK → `ClassSession.id` SET NULL), `uploadedById` (FK → `User.id`), `title`, `description?`, `storageBucket`, `storagePath`, `originalFilename`, `mimeType`, `fileExtension`, `fileSizeBytes`, `isPublished` (`BOOLEAN`, default `true`), timestamps. Indexes: `(batchId, isPublished, createdAt)`, `(uploadedById, createdAt)`, `(classSessionId)`.
- `RecordedLecture`: `id` (UUID PK), `batchId` (FK → `Batch.id`), `subjectId` (FK → `Subject.id`), `teacherUserId` (FK → `User.id`), `classSessionId?` (FK → `ClassSession.id` SET NULL), `createdById?` (FK → `User.id` SET NULL), `title`, `description?`, `youtubeVideoId` (`VARCHAR(16)`), `durationMinutes?`, `isPublished` (`BOOLEAN`, default `true`), `publishedAt?`, timestamps. Indexes: `(batchId, isPublished, createdAt)`, `(teacherUserId, createdAt)`, `(classSessionId)`.

### 3. Quality gates — exact commands & real results
- `npm run db:generate && npm run db:migrate` → **PASS** (`20261119000001_phase3_schedule_materials_lectures` applied on `coachingos_dev`, `coachingos_test`, `coachingos_e2e`)
- `npm run lint` → **PASS** (`0` errors, `0` warnings across backend and frontend)
- `npm run typecheck` → **PASS** (`tsc --noEmit` clean in both workspaces)
- `npm test` → **PASS**
  - Backend: `test/phase1.test.ts` (**25 passed**) + `test/phase2.test.ts` (**10 passed**) + `test/phase3.test.ts` (**5 passed**, including live Supabase Storage upload, signed 5-minute download, public URL denial, and permission-denied check) = **40 passed (40)** in `41.83s`
  - Frontend: `src/test/phase1.test.tsx` (**5 passed**) + `src/test/phase2.test.tsx` (**3 passed**) + `src/test/phase3.test.tsx` (**3 passed**) = **11 passed (11)** in `5.98s`
- `npm run build` → **PASS** (backend TypeScript build + Vite production bundle built in `3.73s`; `BUNDLE_SECRET_HITS=0`)
- `npm run test:e2e` → **PASS** (`frontend/e2e/phase1.spec.ts`: **1 passed** — full multi-role journey including Phase 3 Teacher scheduling a published LIVE class + adding a Recorded Lecture and Student viewing them on `Schedule & Notes`)

### 4. Known bugs, open decisions, credentials & remaining work
- **Known bugs:** None.
- **Open decisions before Phase 4 (`docs/DECISIONS_REQUIRED.md` §E):** D-14, D-15, D-16 (YouTube Live embed, Join attendance logging, class status transition rules).
- **Credentials needed for Phase 4:** None beyond existing local database/Redis and YouTube unlisted video IDs.
- **Remaining work:** Phases 4–8.
