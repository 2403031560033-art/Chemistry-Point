# CoachingOS — Testing Guide (Phases 1, 2 & 3)

## Test suites
1. **Phase 1 Backend integration & security tests** (`backend/test/phase1.test.ts`, 25 tests, Vitest + Supertest against real PostgreSQL `coachingos_test` and Redis):
   - Health & readiness checks (`/health`, `/ready`)
   - Login by case-insensitive ID for `ADMIN`, `TEACHER`, `STUDENT`; HttpOnly cookie flags (D-01, D-47)
   - Rejection of email/phone in the login ID field (D-01)
   - Identical generic `401 INVALID_CREDENTIALS` for wrong password, unknown ID, `INACTIVE` and `ARCHIVED` accounts (D-10)
   - Expired access token (`TOKEN_EXPIRED`) and tampered token (`UNAUTHENTICATED`)
   - Refresh token rotation and reuse detection (`AUTH_REFRESH_REUSE_DETECTED`)
   - 7-day absolute session expiry from login (D-44)
   - Single active session for Student and Teacher (`SESSION_REPLACED` on the old device immediately, D-04, D-51)
   - Unlimited concurrent sessions for Admin (D-04)
   - Forced password change gate (`403 PASSWORD_CHANGE_REQUIRED`) and rejection of reusing the Admin-set password (D-02, D-43)
   - Password rules enforcement (minimum 8 chars, common-password blocklist, not equal to login ID, D-43)
   - Admin password reset: revokes active sessions, forces password change at next login, writes audit without password or hash (D-02, D-45)
   - Reset permissions: Teacher/Student denied (`403`), Admin self-reset blocked (`400`), Admin-on-Admin reset allowed (D-48)
   - Response scan: no endpoint ever returns `passwordHash` or plaintext passwords
   - Status transitions (`ACTIVE` / `INACTIVE` / `ARCHIVED`), default hiding of archived accounts, restoration, and permanent reservation of login IDs (D-10, D-49)
   - Last-active-admin concurrency guard (`SELECT ... FOR UPDATE`, `409 LAST_ACTIVE_ADMIN`, D-39)
   - Admin provisioning another Admin with full access (D-39)
   - Server CLI commands: `admin-bootstrap` (creates first admin, refuses second run, D-03) and `admin-recover` (recovers admin, revokes sessions, refuses non-admin, D-02)
   - Per-IP failed-login rate limiting in Redis; no account lockout (D-46)
   - Route-registry verification: no public signup/forgot-password/unlock routes exist, and every non-public route rejects unauthenticated callers
   - Strict Zod DTO validation blocking mass assignment and role escalation
   - Role-level and own-record session isolation (`403` on Admin APIs for Teacher/Student; `404` when revoking another user's session)
   - Pino log redaction spy proving passwords and tokens are never logged
   - Startup environment validation (`EnvError` on missing/weak `JWT_ACCESS_SECRET` or insecure production cookies)
   - Database trigger `audit_log_immutable` blocking `UPDATE` and `DELETE` on `AuditLog`

2. **Phase 2 Backend integration & permission-matrix tests** (`backend/test/phase2.test.ts`, 10 tests):
   - Subjects CRUD, case-insensitive uniqueness, archive hiding, non-Admin denial (D-18)
   - Courses CRUD, subject validation, teacher create/edit/archive denial (D-18, D-19)
   - Batches (`NORMAL` + `RANKER`, no capacity field, unique code) & Teachers (1 subject on profile, assign/remove batches without deleting historical records) (D-08, D-11, D-19, D-33)
   - Students & Enrolments: multiple simultaneous active enrolments across different batches allowed, duplicate active enrolment in same batch blocked (`409 DUPLICATE_ACTIVE_ENROLMENT`), atomic batch transfer preserving history, archive-only semantics (D-07, D-09, D-11, D-37, D-50)
   - Batch-based permission matrix (D-06, D-08, D-10): Teacher denied on unassigned batch (view + write) and on students outside their assigned batches; immediate access revocation when teacher is removed from a batch; Student denied on another student's batch, course, or profile; Teacher & Student denied (`403`) across all 30+ `/api/v1/admin/*` endpoints; archived Teacher/Student blocked from logging in; atomic rollback on failed batch transfer
   - Self-profile edit (`PATCH /api/v1/auth/profile`, D-40): Student/Teacher can update own phone only; attempts to pass `name`, `loginId`, `subjectId`, `batchIds`, `role` or `status` rejected (`400 VALIDATION_ERROR`)

3. **Phase 3 Backend integration & live Supabase Storage tests** (`backend/test/phase3.test.ts`, 5 tests):
   - Class scheduling (D-12, D-13, D-17): `LIVE` extracts 11-char YouTube video ID & rejects non-YouTube URLs; `OFFLINE` forbids YouTube links; `scheduledEndAt > scheduledStartAt` enforced; draft vs published visibility for enrolled students; `Asia/Kolkata` (`IST`) day boundaries for Today/Tomorrow schedule
   - Scheduling conflict detection & Admin override (D-38): overlapping batch or teacher classes blocked (`409 SCHEDULE_CONFLICT`); Teacher cannot override; Admin can override only with a mandatory reason and is audit-logged (`CLASS_CONFLICT_OVERRIDDEN`)
   - Study material upload & content validation (D-21, D-23, D-41): validates real magic bytes (rejects `.exe`/`.html` disguised as `.pdf`), enforces 25 MB limit and teacher batch scope, replaces file without version history & audits (`MATERIAL_FILE_REPLACED`), and scopes 5-minute (`300s`) signed download links (`GET /api/v1/files/:id/access`)
   - Recorded lecture records (D-12): validates YouTube links, stores 11-char video ID only, enforces teacher batch scope and student published + active enrolment visibility
   - Live Supabase Storage integration test against `SUPABASE_BUCKET_MATERIALS`: real PDF upload, 5-minute signed download URL byte-for-byte verification, unauthenticated public URL denial, and unauthorized student `403` check

4. **Frontend component & guard tests** (`frontend/src/test/phase1.test.tsx`, `phase2.test.tsx`, `phase3.test.tsx`, 11 tests, Vitest + React Testing Library):
   - Phase 1 (5 tests): unauthenticated redirect to `/sign-in`, wrong-role redirect to `/unauthorized` (`403`), `mustChangePassword` redirect to `/change-password`, sign-in ID form & generic error alert, single-flight token refresh & `SESSION_REPLACED` redirect
   - Phase 2 (3 tests): Admin navigation items & Courses/Subjects view, Teacher assigned batches view, Student enrolled batches (Normal + Ranker) & derived courses view
   - Phase 3 (3 tests): Admin Classes & Materials page (`LIVE` YouTube ID + tabs), Teacher Study Materials upload/list page, Student Schedule, Notes & Recorded Lectures page

5. **End-to-end browser smoke test** (`frontend/e2e/phase1.spec.ts`, Playwright):
   - Bootstraps first admin via CLI → signs in → completes forced password change → creates Subject, Course, Batch, Teacher and Student → Teacher signs in, completes forced password change, views assigned Batch & Student, schedules a published `LIVE` class and adds a published Recorded Lecture → Student signs in, completes forced password change, views enrolled Batch, derived Course, and published Class + Recorded Lecture on `Schedule & Notes` → Student blocked from `/admin` (`403`) → Admin resets Student password → Student's open session is immediately signed out.

## Commands
```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```
