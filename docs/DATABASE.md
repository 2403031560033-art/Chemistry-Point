# CoachingOS — Database Specification (Phases 1 & 2)

**Engine:** PostgreSQL 16+ with Prisma ORM (`prisma/schema.prisma`).
**Migrations:**
1. `prisma/migrations/20261118000000_phase1_init`
2. `prisma/migrations/20261118000001_remove_account_lockout` (D-46)
3. `prisma/migrations/20261119000000_phase2_academic_core`

---

## 1. Enums
- `Role`: `ADMIN`, `TEACHER`, `STUDENT`
- `UserStatus`: `ACTIVE`, `INACTIVE`, `ARCHIVED` (D-10)
- `SessionRevokeReason`: `LOGOUT`, `REPLACED_BY_NEW_LOGIN`, `PASSWORD_RESET_BY_ADMIN`, `PASSWORD_CHANGED`, `STATUS_CHANGED`, `REUSE_DETECTED`, `ADMIN_RECOVERY`, `REVOKED_BY_USER`
- `ActorType`: `USER`, `SYSTEM_CLI`, `ANONYMOUS`
- `SubjectStatus`: `ACTIVE`, `INACTIVE`, `ARCHIVED` (D-18)
- `CourseStatus`: `ACTIVE`, `INACTIVE`, `COMPLETED`, `ARCHIVED` (D-18, D-19)
- `BatchStatus`: `ACTIVE`, `INACTIVE`, `COMPLETED`, `ARCHIVED` (D-11, D-19)
- `BatchType`: `NORMAL`, `RANKER` (D-33)
- `EnrolmentStatus`: `ACTIVE`, `COMPLETED`, `DROPPED` (D-11)

---

## 2. Tables

### Phase 1: Identity, Sessions & Audit
- **`User`**: `id` (UUID PK), `role`, `status`, `loginId`, `loginIdNormalized` (`UNIQUE`), `name`, `email?`, `phone?`, `passwordHash`, `mustChangePassword`, `passwordChangedAt?`, `lastLoginAt?`, `archivedAt?`, `createdById?` (FK → `User.id`), timestamps. Index: `(role, status)`.
- **`Session`**: `id` (UUID PK), `userId` (FK → `User.id` CASCADE), `createdAt`, `expiresAt` (`+7 days` from login), `lastUsedAt`, `revokedAt?`, `revokedReason?`, `userAgent?`, `ip?`. Index: `(userId, revokedAt)`.
- **`RefreshToken`**: `id` (UUID PK), `sessionId` (FK → `Session.id` CASCADE), `tokenHash` (`CHAR(64) UNIQUE`), `createdAt`, `rotatedAt?`. Index: `(sessionId)`.
- **`AuditLog`**: `id` (UUID PK), `createdAt`, `actorType`, `actorId?`, `actorLoginId?`, `action`, `entityType?`, `entityId?`, `before?` (JSONB), `after?` (JSONB), `reason?`, `ip?`, `userAgent?`. Indexes: `(createdAt)`, `(entityType, entityId)`, `(actorId)`, `(action)`. Trigger: `audit_log_immutable` (`BEFORE UPDATE OR DELETE`) raises SQLSTATE `55000`.

### Phase 2: Academic Core
- **`Subject`** (D-18):
  - `id` (UUID PK), `name` (`VARCHAR(80)`), `nameNormalized` (`VARCHAR(80) UNIQUE`), `status` (`SubjectStatus`, default `ACTIVE`), timestamps.
  - Index: `(status)`.
- **`TeacherProfile`** (D-08):
  - `userId` (`UUID` PK & FK → `User.id` CASCADE), `subjectId` (`UUID` FK → `Subject.id` RESTRICT), `qualification` (`VARCHAR(160)` NULL), timestamps.
  - Index: `(subjectId)`.
- **`StudentProfile`** (D-07):
  - `userId` (`UUID` PK & FK → `User.id` CASCADE), `guardianName` (`VARCHAR(120)` NULL), `guardianPhone` (`VARCHAR(20)` NULL), `dateOfJoining` (`DATE` NULL), `notes` (`VARCHAR(500)` NULL), timestamps.
  - *(Courses are never stored on the student; they are derived from active batch enrolments via `BatchCourse`.)*
- **`Course`** (D-18, D-19):
  - `id` (UUID PK), `title` (`VARCHAR(160)`), `subjectId` (`UUID` FK → `Subject.id` RESTRICT), `description` (`VARCHAR(1000)` NULL), `status` (`CourseStatus`, default `ACTIVE`), `createdById?` (`UUID`), timestamps.
  - Indexes: `(subjectId, status)`, `(status)`.
- **`Batch`** (D-11, D-19, D-33):
  - `id` (UUID PK), `name` (`VARCHAR(120)`), `code` (`VARCHAR(32)`), `codeNormalized` (`VARCHAR(32) UNIQUE`), `description` (`VARCHAR(1000)` NULL), `academicYear` (`VARCHAR(32)` NULL), `startDate` (`DATE` NULL), `endDate` (`DATE` NULL), `type` (`BatchType`, default `NORMAL`), `status` (`BatchStatus`, default `ACTIVE`), `createdById?` (`UUID`), timestamps.
  - *(No capacity or seat-limit column per D-11.)*
  - Index: `(status, type)`.
- **`BatchCourse`** (D-07):
  - Composite PK `(batchId, courseId)`, FKs → `Batch.id` (CASCADE) and `Course.id` (CASCADE), `createdAt`.
  - Index: `(courseId)`.
- **`BatchTeacher`** (D-08):
  - Composite PK `(batchId, teacherUserId)`, FKs → `Batch.id` (CASCADE) and `User.id` (CASCADE), `assignedById?`, `assignedAt`.
  - Index: `(teacherUserId)`.
- **`Enrolment`** (D-09, D-11):
  - `id` (UUID PK), `studentUserId` (`UUID` FK → `User.id` CASCADE), `batchId` (`UUID` FK → `Batch.id` RESTRICT), `status` (`EnrolmentStatus`, default `ACTIVE`), `startDate` (`DATE`), `endDate` (`DATE` NULL), `reason` (`VARCHAR(500)` NULL), `endedReason` (`VARCHAR(500)` NULL), `assignedById?`, `endedById?`, timestamps.
  - Indexes: `(studentUserId, status)`, `(batchId, status)`.
  - **Partial unique index (`Enrolment_student_batch_active_key`):**
    ```sql
    CREATE UNIQUE INDEX "Enrolment_student_batch_active_key"
      ON "Enrolment"("studentUserId", "batchId")
      WHERE "status" = 'ACTIVE';
    ```
    Blocks duplicate active enrolment in the **same** batch while allowing multiple simultaneous active enrolments across different batches and full historical records.
