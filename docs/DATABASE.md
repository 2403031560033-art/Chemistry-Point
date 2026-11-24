# CoachingOS — Database Specification (Phases 1, 2 & 3)

**Engine:** PostgreSQL 16+ with Prisma ORM (`prisma/schema.prisma`).
**Migrations:**
1. `prisma/migrations/20261118000000_phase1_init`
2. `prisma/migrations/20261118000001_remove_account_lockout` (D-46)
3. `prisma/migrations/20261119000000_phase2_academic_core`
4. `prisma/migrations/20261119000001_phase3_schedule_materials_lectures`
5. `prisma/migrations/20261120000000_phase4_live_joins`
6. `prisma/migrations/20261120000001_phase5a_attendance_exam_track`
7. `prisma/migrations/20261120000002_phase5b_mcq_assessments`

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
- `ClassType`: `LIVE`, `OFFLINE` (D-17)
- `ClassStatus`: `SCHEDULED`, `LIVE`, `COMPLETED`, `CANCELLED` (D-13, D-17)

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

### Phase 3: Class Schedule, Study Materials & Recorded Lectures
- **`ClassSession`** (D-12, D-13, D-17, D-38):
  - `id` (UUID PK), `batchId` (`UUID` FK → `Batch.id` RESTRICT), `subjectId` (`UUID` FK → `Subject.id` RESTRICT), `teacherUserId` (`UUID` FK → `User.id` RESTRICT), `title` (`VARCHAR(160)`), `description` (`VARCHAR(1000)` NULL), `classType` (`ClassType`: `LIVE` | `OFFLINE`), `status` (`ClassStatus`, default `SCHEDULED`), `isPublished` (`BOOLEAN`, default `false` — draft/published state per D-13), `scheduledStartAt` (`TIMESTAMPTZ`), `scheduledEndAt` (`TIMESTAMPTZ`), `youtubeVideoId` (`VARCHAR(16)` NULL — 11-char ID only per D-12), `roomLabel` (`VARCHAR(80)` NULL — physical classroom for `OFFLINE`), `conflictOverrideReason` (`VARCHAR(500)` NULL — Admin override reason per D-38), `createdById?` (`UUID`), timestamps.
  - Indexes: `(batchId, scheduledStartAt)`, `(teacherUserId, scheduledStartAt)`, `(batchId, isPublished, scheduledStartAt)`.
- **`StudyMaterial`** (D-21 to D-24, D-41):
  - `id` (UUID PK), `batchId` (`UUID` FK → `Batch.id` RESTRICT), `subjectId` (`UUID` FK → `Subject.id` RESTRICT), `classSessionId?` (`UUID` FK → `ClassSession.id` SET NULL), `uploadedById` (`UUID` FK → `User.id` RESTRICT), `title` (`VARCHAR(160)`), `description` (`VARCHAR(1000)` NULL), `storageBucket` (`VARCHAR(80)`), `storagePath` (`VARCHAR(500)`), `originalFilename` (`VARCHAR(255)`), `mimeType` (`VARCHAR(120)`), `fileExtension` (`VARCHAR(16)`), `fileSizeBytes` (`INTEGER` <= 26,214,400), `isPublished` (`BOOLEAN`, default `true`), timestamps.
  - *(No version history in Version 1: replacing a file updates `storagePath`, `originalFilename`, `mimeType`, `fileExtension`, `fileSizeBytes`, deletes the previous object in private Supabase Storage, and writes an audit log entry.)*
  - Indexes: `(batchId, isPublished, createdAt)`, `(uploadedById, createdAt)`, `(classSessionId)`.
- **`RecordedLecture`** (D-12):
  - `id` (UUID PK), `batchId` (`UUID` FK → `Batch.id` RESTRICT), `subjectId` (`UUID` FK → `Subject.id` RESTRICT), `teacherUserId` (`UUID` FK → `User.id` RESTRICT), `classSessionId?` (`UUID` FK → `ClassSession.id` SET NULL), `createdById?` (`UUID` FK → `User.id` SET NULL), `title` (`VARCHAR(160)`), `description` (`VARCHAR(1000)` NULL), `youtubeVideoId` (`VARCHAR(16)` — 11-char ID only per D-12), `durationMinutes?` (`INTEGER`), `isPublished` (`BOOLEAN`, default `true`), `publishedAt?` (`TIMESTAMPTZ`), timestamps.
  - Indexes: `(batchId, isPublished, createdAt)`, `(teacherUserId, createdAt)`, `(classSessionId)`.

### Phase 4: YouTube Live Lifecycle & Join Records
- **`ClassSession` (Phase 4 columns, D-16):**
  - Added `liveStartedAt` (`TIMESTAMPTZ(3)` NULL), `liveEndedAt` (`TIMESTAMPTZ(3)` NULL), and `statusChangeReason` (`VARCHAR(500)` NULL — required & audit-logged when Admin ends or cancels a `LIVE` class).
- **`ClassJoin`** (D-15):
  - `id` (UUID PK), `classId` (`UUID` FK → `ClassSession.id` CASCADE), `studentUserId` (`UUID` FK → `User.id` CASCADE), `joinedAt` (`TIMESTAMPTZ(3)` default `now()`), `ip` (`VARCHAR(64)` NULL), `userAgent` (`VARCHAR(400)` NULL).
  - Unique constraint `ClassJoin_classId_studentUserId_key` on `(classId, studentUserId)` — keeps the FIRST `joinedAt` timestamp; repeat clicks do not create duplicates.
  - Indexes: `(classId, joinedAt)`, `(studentUserId, joinedAt)`.

### Phase 5A: Batch Exam Track & Attendance
- **Enums:** `ExamTrack` (`BOARDS`, `JEE`, `NEET`) and `AttendanceStatus` (`PRESENT`, `ABSENT`, `LATE`, `EXCUSED`).
- **`Batch` (Phase 5A column, D-16b):**
  - Added `examTrack` (`ExamTrack`, `NOT NULL DEFAULT 'BOARDS'` — safe for existing rows).
- **`AttendanceRecord`** (D-16c, D-16e):
  - `id` (UUID PK), `classId` (`UUID` FK → `ClassSession.id` CASCADE), `studentUserId` (`UUID` FK → `User.id` CASCADE), `status` (`AttendanceStatus`), `note` (`VARCHAR(500)` NULL), `markedById` (`UUID` FK → `User.id` RESTRICT), `markedAt` (`TIMESTAMPTZ(3)`), `updatedById` (`UUID` FK → `User.id` SET NULL), timestamps.
  - Unique constraint `AttendanceRecord_classId_studentUserId_key` on `(classId, studentUserId)`.
  - Indexes: `(classId, status)`, `(studentUserId, createdAt)`.
- **`AttendanceCorrection`** (D-16e):
  - `id` (UUID PK), `attendanceRecordId` (`UUID` FK → `AttendanceRecord.id` CASCADE), `previousStatus`, `newStatus`, `previousNote?`, `newNote?`, `reason` (`VARCHAR(500)`), `correctedById` (`UUID` FK → `User.id` RESTRICT), `correctedAt` (`TIMESTAMPTZ(3)`).
  - Index: `(attendanceRecordId, correctedAt)`.

### Phase 5B: MCQ Tests, Quizzes, Attempts & Re-attempt Grants
- **Enums:** `AssessmentType` (`TEST`, `QUIZ`), `AssessmentStatus` (`DRAFT`, `PUBLISHED`, `CLOSED`), `AttemptStatus` (`IN_PROGRESS`, `SUBMITTED`, `AUTO_SUBMITTED`).
- **`Assessment`** (D-28a, D-28b): `id`, `type`, `status`, `title`, `description?`, `topic?`, `batchId`, `courseId`, `createdById`, `startAt?`, `durationMinutes?`, `endAt?`, `negativeMarkingEnabled`, `marksPerCorrect` (whole number), `negativeMarksPerWrong` (whole number), `publishedAt?`, `closedAt?`, `resultsPublished`, `resultsPublishedAt?`, `resultsPublishedById?`, timestamps. Indexes: `(batchId, status, type)`, `(createdById, createdAt)`.
- **`AssessmentQuestion`**: `id`, `assessmentId`, `orderIndex`, `prompt`, `options` (JSONB `string[]`), `correctOptionIndex` (server/staff only — NEVER returned to students), `marks?`, optional diagram image (`imageBucket?`, `imagePath?` under `assessments/`, `imageOriginalName?`, `imageMimeType?`, `imageSizeBytes?` <= 5 MB). Index: `(assessmentId, orderIndex)`.
- **`AssessmentReattemptGrant`** (D-28c): `id`, `assessmentId`, `studentUserId`, `grantedById`, `reason`, `windowStartAt`, `windowEndAt` (default +24h), `consumedAt?`, `createdAt`. Index: `(assessmentId, studentUserId, createdAt)`.
- **`AssessmentAttempt`**: `id`, `assessmentId`, `studentUserId`, `attemptNumber`, `reattemptGrantId?` (`UNIQUE`), `status`, `startedAt`, `deadlineAt?`, `submittedAt?`, `totalQuestions`, `maxMarks`, `correctCount`, `wrongCount`, `unattemptedCount`, `positiveMarks`, `negativeMarksDeducted`, `totalMarks`, timestamps. Unique: `(assessmentId, studentUserId, attemptNumber)`. Indexes: `(assessmentId, status, deadlineAt)`, `(studentUserId, assessmentId)`.
- **`AssessmentAnswer`**: `id`, `attemptId`, `questionId`, `selectedOptionIndex?`, `savedAt`. Unique: `(attemptId, questionId)`.

### Phase 5C — Subjective Image-Answer Tests, Manual Grading & 60-Day Cleanup (D-28d to D-28f)
- **Migration:** `20261120000003_phase5c_subjective_tests`
- **Enum update:** `AssessmentType` adds `SUBJECTIVE`.
- **Column additions:** `Assessment.graceMinutes` (`INT`, default `15` for `SUBJECTIVE`), `AssessmentQuestion.modelAnswer` (`VARCHAR(5000)`, staff-only), `AssessmentQuestion.markingChecklist` (`VARCHAR(3000)`, staff-only), `AssessmentAttempt.isGraded` (`BOOLEAN`, default `false`).
- **`SubjectiveAnswerPhoto`**: `id` (UUID PK), `attemptId` (FK → `AssessmentAttempt`), `questionId` (FK → `AssessmentQuestion`), `bucket`, `storagePath` (unique, `answer-sheets/...`), `originalName`, `mimeType`, `sizeBytes`, `isLateUpload` (`BOOLEAN`), `uploadedAt`, `deletedAt?`, `deleteFailedCount` (`INT`, default `0`). Indexes: `(attemptId, questionId, deletedAt)`, `(deletedAt, uploadedAt)`.
- **`SubjectiveGrade`**: `id` (UUID PK), `attemptId` (FK → `AssessmentAttempt`), `questionId` (FK → `AssessmentQuestion`), `marksAwarded` (`INT`), `comment?` (`VARCHAR(1000)`), `gradedById` (FK → `User`), `gradedAt`, `updatedAt`. Unique: `(attemptId, questionId)`. Survives 60-day photo deletion.

### Phase 6 — Fees, Manual Payments, Sequential FY Receipts, In-App Reminders & Manager Role (D-39b, D-31a–c, D-25, D-36)
- **Migration:** `20261122000001_phase6_fees_manager`
- **Enums:** `Role` adds `MANAGER`; `PaymentMethod` (`CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`); `LedgerEntryKind` (`PAYMENT`, `REVERSAL`); `ReceiptStatus` (`ISSUED`, `REVERSED`).
- **`InstituteSettings`**: Singleton (`id = 'default'`), `instituteName` (`Chemistry Point`), `address` (`Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi`), `phone1` (`9336366995`), `phone2` (`8924078524`), `gstNumber?`, `updatedById?`, `updatedAt`.
- **`CourseFeePlan`**: `id` (UUID PK), `courseId` (unique FK → `Course`), `totalFeePaise` (`INT > 0`), `instalmentCount` (`1..60`), `dueDayOfMonth` (`1..28`), `updatedById?`, timestamps.
- **`FeeAccount`**: `id` (UUID PK), `studentUserId` (FK → `User`), `courseId` (FK → `Course`), `startMonth` (`YYYY-MM`), `totalFeePaise`, `instalmentCount`, `dueDayOfMonth` (snapshot), `createdById` (FK → `User`), timestamps. Unique: `(studentUserId, courseId)`. No stored balance column (derived strictly on server from ledger).
- **`FeeInstalment`**: `id` (UUID PK), `feeAccountId` (FK → `FeeAccount`), `instalmentNumber`, `dueDate` (`YYYY-MM-DD` IST), `amountPaise` (`INT > 0`), timestamps. Unique: `(feeAccountId, instalmentNumber)`.
- **`FeeLedgerEntry`** (append-only, enforced by PostgreSQL trigger `fee_ledger_entry_immutable` blocking `UPDATE` and `DELETE`): `id` (UUID PK), `feeAccountId` (FK → `FeeAccount`), `kind` (`PAYMENT`/`REVERSAL`), `amountPaise` (`INT > 0`), `method`, `paymentDate` (`YYYY-MM-DD` IST), `reference?`, `note?`, `idempotencyKey?`, `reversedPaymentId?` (unique self-FK), `reversalReason?`, `balanceAfterPaise`, `actorUserId`, `actorRole`, `actorName`, `actorLoginId`, `createdAt`. Unique: `(feeAccountId, idempotencyKey)`.
- **`FeePaymentAllocation`**: `id` (UUID PK), `ledgerEntryId` (FK → `FeeLedgerEntry`), `instalmentId` (FK → `FeeInstalment`), `allocatedPaise` (`+` on `PAYMENT`, `-` on `REVERSAL`), `createdAt`.
- **`FeeReceiptCounter`**: `financialYear` (`VARCHAR(16)` PK, e.g. `2026-27`), `lastSeq` (`INT`), `updatedAt`.
- **`FeeReceipt`**: `id` (UUID PK), `receiptNumber` (unique, `CP/2026-27/0001`), `financialYear`, `sequenceNumber`, `feeAccountId`, `paymentEntryId` (unique), `reversalEntryId?` (unique), `status` (`ISSUED`/`REVERSED`), `reversedAt?`, `reversalReason?`, student/course/payment/actor snapshots, `createdAt`. Unique: `(financialYear, sequenceNumber)`.
- **`FeeReminder`**: `id` (UUID PK), `studentUserId`, `feeAccountId`, `instalmentId`, `triggerKind`, `triggerDateIst` (`YYYY-MM-DD`), `dueDate`, `unpaidPaise`, `message`, `createdAt`. Unique: `(instalmentId, triggerDateIst)`.

---

## 9. Phase 7A — Ranker Batch Weekly Planner, Progress Tracking, Weekly Report, Candidates & Teacher Recommendations (Migration `20261124000001_phase7a_ranker_planner`)
- **Enums**:
  - `PlannerTopicLevel`: `WEAK`, `OK`, `STRONG`
  - `PlannerTaskStatus`: `PENDING`, `COMPLETED`, `SKIPPED`
  - `RecommendationStatus`: `PENDING`, `APPROVED`, `DECLINED`
- **`RankerWeeklyCheckIn`**: `id` (UUID PK), `studentUserId` (FK → `User.id`), `weekStartDate` (`VARCHAR(10)`, Monday in IST `YYYY-MM-DD`), `weekEndDate` (`VARCHAR(10)`, Sunday in IST `YYYY-MM-DD`), `monHours`, `tueHours`, `wedHours`, `thuHours`, `friHours`, `satHours`, `sunHours` (`0..16`), `goalText?` (`VARCHAR(500)`), `nextTestDate?` (`VARCHAR(10)`), `createdAt`, `updatedAt`. Unique: `(studentUserId, weekStartDate)`. Index: `(studentUserId, weekStartDate)`.
- **`RankerCheckInTopic`**: `id` (UUID PK), `checkInId` (FK → `RankerWeeklyCheckIn.id` CASCADE), `sortOrder` (`1..30`), `topicName` (`VARCHAR(100)`), `level` (`PlannerTopicLevel`), `note?` (`VARCHAR(500)`), `createdAt`. Index: `(checkInId, sortOrder)`.
- **`RankerPlanTask`**: `id` (UUID PK), `checkInId` (FK → `RankerWeeklyCheckIn.id` CASCADE), `topicId?` (FK → `RankerCheckInTopic.id` SET NULL), `studentUserId` (FK → `User.id` CASCADE), `dayIndex` (`0..6`, Mon..Sun), `dateIst` (`VARCHAR(10)`), `sortOrder`, `topicName` (`VARCHAR(100)`), `level` (`PlannerTopicLevel`), `durationMinutes`, `plannedMinutes`, `isRevision` (`BOOLEAN`), `reasonText` (`VARCHAR(200)`), `status` (`PlannerTaskStatus`, default `PENDING`), `completedAt?`, `skippedAt?`, `createdAt`, `updatedAt`. Indexes: `(checkInId, dayIndex, sortOrder)`, `(studentUserId, dateIst)`.
- **`RankerTaskHistory`**: `id` (UUID PK), `taskId` (FK → `RankerPlanTask.id` CASCADE), `action` (`VARCHAR(48)`), `fromStatus?`, `toStatus`, `fromDayIndex?`, `toDayIndex`, `fromDurationMinutes?`, `toDurationMinutes`, `fromTopicName?`, `toTopicName`, `createdAt`. Index: `(taskId, createdAt)`.
- **`RankerRecommendation`**: `id` (UUID PK), `studentUserId` (FK → `User.id` CASCADE), `teacherUserId` (FK → `User.id` CASCADE), `batchId?` (FK → `Batch.id` SET NULL), `note` (`VARCHAR(1000)`), `averagePercentage` (`DOUBLE PRECISION`), `publishedResultCount` (`INTEGER`), `status` (`RecommendationStatus`, default `PENDING`), `decidedByUserId?` (FK → `User.id` SET NULL), `decidedAt?`, `decisionNote?` (`VARCHAR(500)`), `createdAt`, `updatedAt`. Indexes: `(studentUserId, status)`, `(teacherUserId, createdAt)`, `(status, createdAt)`.

---

## 10. Phase 7B — Feedback Form Links & In-App Student Notifications (Migration `20261124000002_phase7b_feedback_notifications`)
- **Enum**: `NotificationKind` (`UPCOMING_CLASS`, `LIVE_NOW_CLASS`, `UPCOMING_TEST`, `QUIZ_OPENED`, `FEE_REMINDER`, `RESULT_PUBLISHED`).
- **`FeedbackFormLink`**: `id` (UUID PK), `title` (`VARCHAR(160)`), `url` (`VARCHAR(500)`, strictly validated `https://forms.gle/...` or `https://docs.google.com/forms/...`), `description?` (`VARCHAR(500)`), `isActive` (`BOOLEAN`, default `true`), `createdById?` (FK → `User.id` SET NULL), `createdAt`, `updatedAt`. Index: `(isActive, createdAt)`.
- **`Notification`**: `id` (UUID PK), `studentUserId` (FK → `User.id` CASCADE), `batchId?` (FK → `Batch.id` CASCADE), `kind` (`NotificationKind`), `title` (`VARCHAR(200)`), `body` (`VARCHAR(500)`), `link` (`VARCHAR(200)`), `reference` (`VARCHAR(120)`), `dedupeKey` (`VARCHAR(160)`), `readAt?` (`TIMESTAMPTZ(3)`), `createdAt`. Unique: `(studentUserId, dedupeKey)`. Indexes: `(studentUserId, readAt, createdAt)`, `(createdAt)`.

---

## 11. Phase 8A — Safe Permanent Delete Login-ID Reservation (Migration `20261124000003_phase8a_deleted_login_ids`)
- **`DeletedLoginId`** (`D-37b / D-50b`, `D-49`): `id` (UUID PK), `loginId` (`VARCHAR(64)`), `loginIdNormalized` (`VARCHAR(64)` UNIQUE), `deletedUserId` (`UUID`), `deletedName` (`VARCHAR(120)`), `deletedRole` (`Role`), `deletedByUserId?` (`UUID`), `deletedByLoginId?` (`VARCHAR(64)`), `reason` (`VARCHAR(500)`), `deletedAt` (`TIMESTAMPTZ(3)`). Index: `(deletedAt)`. Ensures a permanently deleted user's login ID can NEVER be reused by any new or updated account across `User`, `Student`, `Teacher`, or `Manager` endpoints.

---

## 12. Phase 8B-2 — Hot-Query Composite Indexes for 300-Student Load & Reports (Migration `20261124000004_phase8b2_hot_query_indexes`)
- **`FeeLedgerEntry`**: Added composite index `FeeLedgerEntry_kind_paymentDate_createdAt_idx` on `("kind", "paymentDate", "createdAt")` so date-range fee collection reports (`GET /reports/fees`, `GET /reports/fees.csv`) execute via an `Index Scan` without sequential table scans.
- **`Notification`**: Added composite index `Notification_studentUserId_batchId_createdAt_idx` on `("studentUserId", "batchId", "createdAt")` so 45-second student notification polling (`GET /student/notifications`) executes via an `Index Scan`.
