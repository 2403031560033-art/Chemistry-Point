# CoachingOS — API Specification (Phases 1, 2 & 3)

Base path: `/api/v1`

## Response envelope (PRD §8)
Success:
```json
{ "success": true, "message": "OK", "data": {}, "meta": {} }
```
Error:
```json
{ "success": false, "message": "Human-readable message", "code": "ERROR_CODE", "details": [] }
```

---

## 1. Health & Authentication (Phase 1 + D-40)
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Process liveness (`200`) |
| `GET` | `/api/v1/ready` | Public | PostgreSQL + Redis connectivity (`200` or `503 NOT_READY`) |
| `POST` | `/api/v1/auth/login` | Public | Login by ID + password (D-01, D-46) |
| `POST` | `/api/v1/auth/refresh` | Public (Cookie + CSRF) | Refresh token rotation & reuse detection |
| `POST` | `/api/v1/auth/logout` | `ADMIN`, `TEACHER`, `STUDENT` | Revoke current session |
| `GET` | `/api/v1/auth/me` | `ADMIN`, `TEACHER`, `STUDENT` | Current user & session expiry |
| `PATCH` | `/api/v1/auth/profile` | `ADMIN`, `TEACHER`, `STUDENT` | Body `{ phone }` (`.strict()`). Updates caller's own phone number (D-40). Any attempt to pass `name`, `loginId`, `subjectId`, `batchIds`, `role` or `status` is rejected with `400 VALIDATION_ERROR`. |
| `POST` | `/api/v1/auth/change-password` | `ADMIN`, `TEACHER`, `STUDENT` | Change own password (D-43) |
| `GET` | `/api/v1/auth/sessions` | `ADMIN`, `TEACHER`, `STUDENT` | List own active sessions |
| `DELETE` | `/api/v1/auth/sessions/:id` | `ADMIN`, `TEACHER`, `STUDENT` | Revoke own session |

---

## 2. Admin Endpoints (`ADMIN` only)

### Users (generic account & password reset)
- `POST /api/v1/admin/users`, `GET /api/v1/admin/users`, `GET /api/v1/admin/users/:id`, `PATCH /api/v1/admin/users/:id`, `POST /api/v1/admin/users/:id/reset-password`, `PATCH /api/v1/admin/users/:id/status`

### Subjects (D-18)
| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/admin/subjects` | Body `{ name }` (`.strict()`). Unique case-insensitive name (`409 SUBJECT_NAME_TAKEN`). |
| `GET` | `/api/v1/admin/subjects` | Query `status?`, `includeArchived?`. Excludes `ARCHIVED` by default. |
| `PATCH` | `/api/v1/admin/subjects/:id` | Body `{ name }` (`.strict()`). |
| `PATCH` | `/api/v1/admin/subjects/:id/status` | Body `{ status: 'ACTIVE' \| 'INACTIVE' \| 'ARCHIVED', reason? }`. |

### Courses (D-18, D-19)
| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/admin/courses` | Body `{ title, subjectId, description? }` (`.strict()`). Validates active/non-archived `subjectId`. |
| `GET` | `/api/v1/admin/courses` | Query `page`, `pageSize`, `subjectId?`, `status?`, `q?`, `sortBy` (`createdAt`\|`title`), `sortOrder`. Excludes `ARCHIVED` by default. |
| `GET` | `/api/v1/admin/courses/:id` | Course details + linked batches. |
| `PATCH` | `/api/v1/admin/courses/:id` | Body `{ title?, subjectId?, description? }` (`.strict()`). |
| `PATCH` | `/api/v1/admin/courses/:id/status` | Body `{ status: 'ACTIVE' \| 'INACTIVE' \| 'COMPLETED' \| 'ARCHIVED', reason? }`. |

### Teachers (D-08, D-10)
| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/admin/teachers` | Body `{ loginId, name, initialPassword, subjectId, qualification?, email?, phone?, batchIds? }` (`.strict()`). Creates `TEACHER` user + `TeacherProfile` (1 subject) + optional `BatchTeacher` links. |
| `GET` | `/api/v1/admin/teachers` | Query `page`, `pageSize`, `status?`, `subjectId?`, `batchId?`, `q?`, `sortBy`, `sortOrder`. Excludes `ARCHIVED` by default. |
| `GET` | `/api/v1/admin/teachers/:id` | Teacher profile + assigned batches. |
| `PATCH` | `/api/v1/admin/teachers/:id` | Body `{ loginId?, name?, subjectId?, qualification?, email?, phone? }` (`.strict()`). |
| `PATCH` | `/api/v1/admin/teachers/:id/status` | Body `{ status: 'ACTIVE' \| 'INACTIVE' \| 'ARCHIVED', reason? }`. Revokes active sessions on `INACTIVE`/`ARCHIVED`. |
| `POST` | `/api/v1/admin/teachers/:id/assign-batches` | Body `{ batchIds: string[] }` (`.strict()`). Replaces the teacher's batch assignments without deleting historical notes, classes or attendance records. |

### Batches (D-08, D-11, D-19, D-33)
| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/admin/batches` | Body `{ name, code, type?: 'NORMAL' \| 'RANKER', academicYear?, description?, startDate?, endDate?, courseIds?, teacherIds? }` (`.strict()`). No capacity field. Unique case-insensitive `code` (`409 BATCH_CODE_TAKEN`). |
| `GET` | `/api/v1/admin/batches` | Query `page`, `pageSize`, `status?`, `type?`, `courseId?`, `teacherUserId?`, `q?`, `sortBy`, `sortOrder`. Excludes `ARCHIVED` by default. |
| `GET` | `/api/v1/admin/batches/:id` | Batch details including linked courses, assigned teachers, active students and enrolment history. |
| `PATCH` | `/api/v1/admin/batches/:id` | Body `{ name?, code?, type?, academicYear?, description?, startDate?, endDate? }` (`.strict()`). |
| `PATCH` | `/api/v1/admin/batches/:id/status` | Body `{ status: 'ACTIVE' \| 'INACTIVE' \| 'COMPLETED' \| 'ARCHIVED', reason? }`. |
| `POST` | `/api/v1/admin/batches/:id/teachers` | Body `{ teacherUserId }` (`.strict()`). Assigns teacher to batch. |
| `DELETE` | `/api/v1/admin/batches/:id/teachers/:teacherUserId` | Removes teacher from batch. |
| `POST` | `/api/v1/admin/batches/:id/courses` | Body `{ courseId }` (`.strict()`). Links course to batch. |
| `DELETE` | `/api/v1/admin/batches/:id/courses/:courseId` | Unlinks course from batch. |
| `POST` | `/api/v1/admin/batches/:id/students` | Body `{ studentUserId, startDate?, reason? }` (`.strict()`). Enrols student in batch (`409 DUPLICATE_ACTIVE_ENROLMENT` if already active in that batch). |

### Students & Enrolments (D-07, D-09, D-10, D-11, D-50)
| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/admin/students` | Body `{ loginId, name, initialPassword, guardianName?, guardianPhone?, dateOfJoining?, email?, phone?, notes?, batchIds? }` (`.strict()`). Creates `STUDENT` user + `StudentProfile` + optional initial `Enrolment` records. |
| `GET` | `/api/v1/admin/students` | Query `page`, `pageSize`, `status?`, `batchId?`, `enrolmentStatus?`, `q?`, `sortBy`, `sortOrder`. Excludes `ARCHIVED` by default. |
| `GET` | `/api/v1/admin/students/:id` | Student profile, active batches, full enrolment history, and courses derived from active batches. |
| `PATCH` | `/api/v1/admin/students/:id` | Body `{ loginId?, name?, guardianName?, guardianPhone?, dateOfJoining?, email?, phone?, notes? }` (`.strict()`). |
| `PATCH` | `/api/v1/admin/students/:id/status` | Body `{ status: 'ACTIVE' \| 'INACTIVE' \| 'ARCHIVED', reason? }`. No permanent delete in Phase 2 (D-50). |
| `POST` | `/api/v1/admin/students/:id/enrolments` | Body `{ batchId, startDate?, reason? }` (`.strict()`). Allows multiple active enrolments across different batches; blocks duplicate active enrolment in the same batch (`409 DUPLICATE_ACTIVE_ENROLMENT`). |
| `PATCH` | `/api/v1/admin/students/:id/enrolments/:enrolmentId` | Body `{ status: 'COMPLETED' \| 'DROPPED', endDate?, endedReason }` (`.strict()`). Ends an active enrolment and preserves history. |
| `POST` | `/api/v1/admin/students/:id/enrolments/transfer` | Body `{ fromEnrolmentId, toBatchId, endStatus?: 'COMPLETED' \| 'DROPPED', date?, reason }` (`.strict()`). Atomically ends the old enrolment and creates a new active enrolment in the target batch with date and reason. |

### Classes, Study Materials & Recorded Lectures — Admin (Phase 3: D-12, D-13, D-17, D-21–D-24, D-38, D-41)
| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/admin/classes` | Body `{ batchId, teacherUserId, subjectId?, title, description?, classType: 'LIVE' \| 'OFFLINE', scheduledStartAt, scheduledEndAt, youtubeUrl?, roomLabel?, isPublished?, overrideConflicts?, conflictOverrideReason? }` (`.strict()`). Validates `scheduledEndAt > scheduledStartAt`, extracts 11-char YouTube ID for `LIVE` (forbids YouTube URL on `OFFLINE`), detects overlapping batch/teacher classes (`409 SCHEDULE_CONFLICT`), and allows Admin conflict override only with a non-empty `conflictOverrideReason` (audit-logged as `CLASS_CONFLICT_OVERRIDDEN`). |
| `GET` | `/api/v1/admin/classes` | Query `batchId?`, `teacherUserId?`, `subjectId?`, `classType?`, `status?`, `isPublished?`, `date?` (`YYYY-MM-DD` in `Asia/Kolkata`), `from?`, `to?`. |
| `GET` | `/api/v1/admin/classes/:id` | Single class session detail. |
| `PATCH` | `/api/v1/admin/classes/:id` | Body `{ title?, description?, classType?, status?, isPublished?, scheduledStartAt?, scheduledEndAt?, youtubeUrl?, roomLabel?, teacherUserId?, subjectId?, overrideConflicts?, conflictOverrideReason? }` (`.strict()`). |
| `DELETE` | `/api/v1/admin/classes/:id` | Deletes a class session and writes `CLASS_DELETED` audit log. |
| `POST` | `/api/v1/admin/materials` | `multipart/form-data` (`file`, `batchId`, `subjectId?`, `classSessionId?`, `title`, `description?`, `isPublished?`). Validates file magic bytes (`PDF`, `DOC/DOCX`, `PPT/PPTX`, `JPG`, `PNG`) and 25 MB limit (`415 UNSUPPORTED_FILE_TYPE` / `413 PAYLOAD_TOO_LARGE`), uploads to private Supabase bucket `SUPABASE_BUCKET_MATERIALS`, and writes `MATERIAL_UPLOADED` audit log. |
| `GET` | `/api/v1/admin/materials` | Query `batchId?`, `subjectId?`, `classSessionId?`, `isPublished?`, `q?`. |
| `PATCH` | `/api/v1/admin/materials/:id` | Body `{ title?, description?, isPublished?, classSessionId? }` (`.strict()`). |
| `POST` | `/api/v1/admin/materials/:id/replace-file` | `multipart/form-data` (`file`). Replaces existing file in Supabase Storage without version history (D-21) and writes `MATERIAL_FILE_REPLACED` audit log. |
| `DELETE` | `/api/v1/admin/materials/:id` | Deletes record and Supabase Storage object (`MATERIAL_DELETED`). |
| `POST` | `/api/v1/admin/lectures` | Body `{ batchId, teacherUserId, subjectId?, classSessionId?, title, description?, youtubeUrl, durationMinutes?, isPublished? }` (`.strict()`). Validates YouTube URL (`youtube.com`/`youtu.be`) and stores 11-char video ID only (D-12). |
| `GET` | `/api/v1/admin/lectures` | Query `batchId?`, `teacherUserId?`, `subjectId?`, `isPublished?`, `q?`. |
| `PATCH` | `/api/v1/admin/lectures/:id` | Body `{ title?, description?, youtubeUrl?, durationMinutes?, isPublished?, classSessionId? }` (`.strict()`). |
| `DELETE` | `/api/v1/admin/lectures/:id` | Deletes recorded lecture record (`RECORDED_LECTURE_DELETED`). |

---

## 3. Teacher Scoped Endpoints (`TEACHER` only, D-08, D-12, D-13, D-17, D-21–D-24, D-38)
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/teacher/batches` | Lists only non-archived batches assigned to the logged-in teacher. |
| `GET` | `/api/v1/teacher/batches/:id` | Returns batch detail & student roster if assigned; `403 FORBIDDEN` if unassigned. |
| `GET` | `/api/v1/teacher/students` | Lists all non-archived students enrolled in the teacher's assigned batches. Optional `?batchId=` (must be assigned, else `403`) and `?q=`. |
| `GET` | `/api/v1/teacher/students/:id` | Returns student detail scoped to the teacher's batches; `403 FORBIDDEN` if student is not in any batch assigned to the teacher. |
| `GET` | `/api/v1/teacher/courses` | Lists courses linked to the teacher's assigned batches. |
| `POST` | `/api/v1/teacher/classes` | Body `{ batchId, title, description?, classType: 'LIVE' \| 'OFFLINE', scheduledStartAt, scheduledEndAt, youtubeUrl?, roomLabel?, isPublished? }` (`.strict()`). Must be assigned to `batchId` (`403` otherwise). Subject comes from the teacher's `TeacherProfile`. Any conflict is strictly blocked with `409 SCHEDULE_CONFLICT` (teachers cannot override per D-38). |
| `GET` | `/api/v1/teacher/classes` | Lists classes for the teacher's assigned batches (optional `?batchId=`, `?date=`, `?isPublished=`, `?classType=`, `?status=`). |
| `GET` | `/api/v1/teacher/classes/:id` | Single class session detail if in an assigned batch (`403` otherwise). |
| `PATCH` | `/api/v1/teacher/classes/:id` | Updates a class in an assigned batch; conflicts blocked (`409 SCHEDULE_CONFLICT`). |
| `POST` | `/api/v1/teacher/materials` | `multipart/form-data` (`file`, `batchId`, `classSessionId?`, `title`, `description?`, `isPublished?`). Must be assigned to `batchId` (`403` otherwise). Validates real magic bytes and uploads to private Supabase bucket. |
| `GET` | `/api/v1/teacher/materials` | Lists study materials for the teacher's assigned batches. |
| `PATCH` | `/api/v1/teacher/materials/:id` | Updates metadata/publish state for material in an assigned batch (`403` otherwise). |
| `POST` | `/api/v1/teacher/materials/:id/replace-file` | Replaces material file in Supabase Storage without version history (`MATERIAL_FILE_REPLACED` audit log). |
| `DELETE` | `/api/v1/teacher/materials/:id` | Deletes material in an assigned batch. |
| `POST` | `/api/v1/teacher/lectures` | Body `{ batchId, classSessionId?, title, description?, youtubeUrl, durationMinutes?, isPublished? }` (`.strict()`). Must be assigned to `batchId` (`403` otherwise). Validates YouTube URL and stores 11-char video ID only. |
| `GET` | `/api/v1/teacher/lectures` | Lists recorded lectures for the teacher's assigned batches. |
| `PATCH` | `/api/v1/teacher/lectures/:id` | Updates a recorded lecture in an assigned batch (`403` otherwise). |
| `DELETE` | `/api/v1/teacher/lectures/:id` | Deletes a recorded lecture in an assigned batch. |

---

## 4. Student Scoped Endpoints (`STUDENT` only, D-07, D-09, D-10, D-12, D-13, D-22)
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/student/batches` | Lists batches where the logged-in student holds an `ACTIVE` enrolment. |
| `GET` | `/api/v1/student/batches/:id` | Returns batch detail if the student holds an `ACTIVE` enrolment in it; `403 FORBIDDEN` otherwise. |
| `GET` | `/api/v1/student/courses` | Lists courses derived from the student's `ACTIVE` batch enrolments. |
| `GET` | `/api/v1/student/courses/:id` | Returns course detail if linked to an active batch of the student; `403 FORBIDDEN` otherwise. |
| `GET` | `/api/v1/student/schedule` | Returns published (`isPublished = true`) classes for the student's `ACTIVE` batches, including `todayClasses` and `tomorrowClasses` computed in `Asia/Kolkata` (`IST`), plus optional `?date=YYYY-MM-DD` or `?batchId=` filtering (`403` if `batchId` is not an active batch of the student). |
| `GET` | `/api/v1/student/materials` | Lists published (`isPublished = true`) study materials for the student's `ACTIVE` batches (`403` if filtered by an unenrolled `batchId`). Never exposes raw storage credentials. |
| `GET` | `/api/v1/student/lectures` | Lists published (`isPublished = true`) recorded lectures for the student's `ACTIVE` batches (`403` if filtered by an unenrolled `batchId`). |

---

## 5. Signed File Download Endpoint (D-22, D-24)
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/files/:id/access` | `ADMIN`, `TEACHER`, `STUDENT` | Verifies permission (`ADMIN`: any material; `TEACHER`: material in an assigned batch; `STUDENT`: published material in a batch where the student has an `ACTIVE` enrolment, else `403 FORBIDDEN`), then generates a 5-minute (`expiresInSeconds: 300`) signed Supabase Storage download URL and writes `MATERIAL_DOWNLOAD_LINK_ISSUED` to `AuditLog`. |

---

## 6. YouTube Live Lifecycle, Join Records & Recordings (Phase 4: D-14, D-15, D-16)
| Method | Path | Access | Description |
|---|---|---|---|
| `PATCH` | `/api/v1/admin/classes/:id/status` | `ADMIN` | Body `{ status: 'LIVE' \| 'COMPLETED' \| 'CANCELLED', reason? }` (`.strict()`). Enforces forward-only transitions (`SCHEDULED → LIVE → COMPLETED` or `SCHEDULED/LIVE → CANCELLED`; no going backwards, `400 INVALID_STATUS_TRANSITION`). Requires non-empty `reason` when Admin ends or cancels a `LIVE` class (`CLASS_STATUS_CHANGED` audit log). |
| `PATCH` | `/api/v1/teacher/classes/:id/status` | `TEACHER` | Same forward-only state machine for classes in the teacher's assigned batches (`403 FORBIDDEN` otherwise). |
| `POST` | `/api/v1/student/classes/:id/join` | `STUDENT` | Requires `ACTIVE` enrolment in the batch (`403`), `isPublished = true` (`403`), `classType = LIVE` (`400 OFFLINE_CLASS_NO_JOIN`), and `status = LIVE` (`400 CLASS_NOT_LIVE`). Upserts one `ClassJoin` per `(classId, studentUserId)` preserving the FIRST `joinedAt` timestamp, and returns the `youtube-nocookie.com` `embedUrl` (`autoplay=0`). |
| `GET` | `/api/v1/student/classes/:id/player` | `STUDENT` | Returns `youtube-nocookie.com` `embedUrl` (`autoplay=0`) only for an actively enrolled student while a published `LIVE` class has `status = LIVE`. Raw `youtubeUrl` is never exposed to students. |
| `GET` | `/api/v1/teacher/classes/:id/joins` | `TEACHER` | Lists student join records (`studentUserId`, `loginId`, `name`, `joinedAt`) for a class in an assigned batch (`403` otherwise). |
| `GET` | `/api/v1/admin/classes/:id/joins` | `ADMIN` | Lists student join records for any class. |
| `POST` | `/api/v1/teacher/classes/:id/publish-recording` | `TEACHER` | Body `{ title?, description?, durationMinutes? }` (`.strict()`). Publishes a `LIVE` class's stored YouTube video ID as a `RecordedLecture` for that batch (`CLASS_RECORDING_PUBLISHED` audit log; `403` if unassigned). |
| `POST` | `/api/v1/admin/classes/:id/publish-recording` | `ADMIN` | Admin equivalent of publishing a `LIVE` class's recording as a `RecordedLecture`. |

---

## 7. Attendance & Batch Exam Track (Phase 5A: D-16b to D-16f)
- **Batch `examTrack` (D-16b):** `POST /api/v1/admin/batches` and `PATCH /api/v1/admin/batches/:id` accept `examTrack: 'BOARDS' | 'JEE' | 'NEET'` (default `'BOARDS'`). `GET /api/v1/admin/batches` accepts `?examTrack=`. Admin-only.

| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/teacher/classes/:id/attendance` | `TEACHER` | Read-only attendance sheet for an assigned batch's class (`403` if unassigned). Lists only `ACTIVE` students enrolled on/before the class IST date. For unsaved `LIVE` classes, returns `isPreFillSuggestion: true` and `suggestedStatus` (`PRESENT` if joined, `ABSENT` otherwise) without writing to DB; `OFFLINE` classes have `suggestedStatus: null`. |
| `PUT` | `/api/v1/teacher/classes/:id/attendance` | `TEACHER` | Body `{ records: [{ studentUserId, status, note? }], correctionReason? }` (`.strict()`). Saves initial attendance (`ATTENDANCE_SAVED`) or updates saved records (requires `correctionReason`, creates `AttendanceCorrection`, writes `ATTENDANCE_CORRECTED`). |
| `PATCH` | `/api/v1/teacher/attendance/:recordId` | `TEACHER` | Body `{ status, note?, reason }` (`.strict()`). Corrects a single saved attendance record in an assigned batch, preserving history in `AttendanceCorrection` and auditing `ATTENDANCE_CORRECTED`. |
| `GET` | `/api/v1/teacher/attendance/export.csv` | `TEACHER` | Query `batchId?`, `classId?`, `from?`, `to?` (`YYYY-MM-DD` IST). Server-scoped to assigned batches (`403` on unassigned batch/class). Escapes CSV formula injection (`=`, `+`, `-`, `@`). |
| `GET` | `/api/v1/admin/classes/:id/attendance` | `ADMIN` | Admin equivalent of attendance sheet retrieval. |
| `PUT` | `/api/v1/admin/classes/:id/attendance` | `ADMIN` | Admin equivalent of attendance save/bulk correction. |
| `PATCH` | `/api/v1/admin/attendance/:recordId` | `ADMIN` | Admin equivalent of single-record attendance correction. |
| `GET` | `/api/v1/admin/attendance/export.csv` | `ADMIN` | Admin CSV export across all batches with formula-injection escaping (`ATTENDANCE_EXPORTED` audit log). |
| `GET` | `/api/v1/student/attendance` | `STUDENT` | Query `batchId?` (`403` if not actively enrolled). Returns ONLY the student's own attendance records and simple per-batch attendance percentage (`(PRESENT + LATE) / totalClasses * 100`). |

---

## 8. MCQ Tests, Quizzes & Results (Phase 5B: D-28a to D-28c)
| Method | Path | Access | Description |
|---|---|---|---|
| `POST` | `/api/v1/{admin,teacher}/assessments` | `ADMIN`, `TEACHER` | Create DRAFT `TEST` or `QUIZ` (teacher assigned batch only). Rejects `QUIZ` and negative marking on `BOARDS` batches (`400 QUIZ_NOT_ALLOWED_FOR_BOARDS` / `NEGATIVE_MARKING_NOT_ALLOWED`). Whole-number marks only. |
| `GET` | `/api/v1/{admin,teacher}/assessments` | `ADMIN`, `TEACHER` | List assessments in scope (`?batchId=`, `?type=`, `?status=`). |
| `GET` | `/api/v1/{admin,teacher}/assessments/:id` | `ADMIN`, `TEACHER` | Assessment detail including questions (with `correctOptionIndex`), `isLocked`, and `reattemptGrants`. |
| `PATCH` | `/api/v1/{admin,teacher}/assessments/:id` | `ADMIN`, `TEACHER` | Edit metadata/marks (`400 ASSESSMENT_LOCKED` on marks change once any attempt exists). |
| `POST` | `/api/v1/{admin,teacher}/assessments/:id/publish` | `ADMIN`, `TEACHER` | Publish DRAFT assessment (requires >= 1 question). |
| `POST` | `/api/v1/{admin,teacher}/assessments/:id/close` | `ADMIN`, `TEACHER` | Close a published assessment/quiz. |
| `POST/PATCH/DELETE` | `/api/v1/{admin,teacher}/assessments/:id/questions(/:questionId)` | `ADMIN`, `TEACHER` | Add/edit/delete single-correct MCQ questions (`400 ASSESSMENT_LOCKED` once any attempt exists). |
| `POST` | `/api/v1/{admin,teacher}/assessments/:id/questions/:questionId/image` | `ADMIN`, `TEACHER` | Upload optional JPG/PNG diagram image (magic-byte validated, 5 MB max, stored under `assessments/` in private `SUPABASE_BUCKET_MATERIALS`). |
| `POST` | `/api/v1/{admin,teacher}/assessments/:id/publish-results` | `ADMIN`, `TEACHER` | Lazily sweeps expired attempts and publishes `TEST` results manually (`ASSESSMENT_RESULTS_PUBLISHED` audit log). |
| `POST` | `/api/v1/{admin,teacher}/assessments/:id/reattempt-grants` | `ADMIN`, `TEACHER` | Grant a re-attempt for a specific student with mandatory `reason` and window (default 24h); keeps old attempt and audit-logs `ASSESSMENT_REATTEMPT_GRANTED`. |
| `GET` | `/api/v1/{admin,teacher}/assessments/:id/results` | `ADMIN`, `TEACHER` | Scoped results table sorted by `totalMarks desc` (including `NOT_ATTEMPTED` students). |
| `GET` | `/api/v1/{admin,teacher}/assessments/:id/results.csv` | `ADMIN`, `TEACHER` | Server-scoped CSV export with formula-injection escaping (`=`, `+`, `-`, `@`). |
| `GET` | `/api/v1/student/assessments` | `STUDENT` | Lists published/closed assessments of active batches (never `DRAFT`). Returns own `resultStatus` (`NOT_ATTEMPTED`/`IN_PROGRESS`/`PENDING`/`PUBLISHED`) and own `myResult` (marks & counts only; never `correctOptionIndex`, `isCorrect`, rank, or other students). |
| `POST` | `/api/v1/student/assessments/:id/start` | `STUDENT` | Starts or resumes an attempt using server time (`400 ASSESSMENT_NOT_OPEN` before start, `400 ATTEMPT_DEADLINE_PASSED` after end, `409 ATTEMPT_ALREADY_EXISTS` without active re-attempt grant). Returns sanitized questions + 5-min signed diagram URLs. |
| `GET` | `/api/v1/student/attempts/:attemptId` | `STUDENT` | Reads/resumes own attempt (`403` for other students); lazily auto-submits if deadline passed. |
| `PUT` | `/api/v1/student/attempts/:attemptId/answers` | `STUDENT` | Autosaves selected options during `IN_PROGRESS`; auto-submits & returns `400 ATTEMPT_DEADLINE_PASSED` if past deadline. |
| `POST` | `/api/v1/student/attempts/:attemptId/submit` | `STUDENT` | Submits and grades attempt (refuses after deadline with `400 ATTEMPT_DEADLINE_PASSED` after auto-submitting). |

---

## 9. Subjective Image-Answer Tests & Manual Grading (Phase 5C: D-28d to D-28f)
- `POST /api/v1/{admin,teacher}/assessments` also accepts `type: 'SUBJECTIVE'` (any batch including `BOARDS`; negative marking rejected; requires `startAt` + `durationMinutes`; automatic 15-minute upload grace period).
- `POST /api/v1/{admin,teacher}/assessments/:id/publish-results` refuses (`400 UNGRADED_ATTEMPTS_EXIST`) for `SUBJECTIVE` tests while any submitted attempt with >= 1 photo is ungraded. Attempts with 0 photos are marked `NOT_ATTEMPTED` (0 marks, no grading needed).

| Method | Path | Access | Description |
|---|---|---|---|
| `POST` | `/api/v1/{admin,teacher}/assessments/:id/subjective-questions` | `ADMIN`, `TEACHER` | Adds a subjective question (`prompt`, `maxMarks`, optional `modelAnswer` & `markingChecklist` — teacher/Admin only, NEVER returned to students). Locked after first attempt. |
| `PATCH` | `/api/v1/{admin,teacher}/assessments/:id/subjective-questions/:questionId` | `ADMIN`, `TEACHER` | Updates a subjective question before the first attempt. |
| `POST` | `/api/v1/student/attempts/:attemptId/questions/:questionId/photos` | `STUDENT` | Multipart upload (`file` field) of a handwritten answer photo. Magic-byte JPG/PNG only, 5 MB max, up to 4 active photos per question (`400 PHOTO_LIMIT_EXCEEDED`). Stored in private `SUPABASE_BUCKET_MATERIALS` under `answer-sheets/`. Flags `isLateUpload = true` during the 15-minute grace period; refuses (`400 ATTEMPT_DEADLINE_PASSED`) and auto-closes after grace ends. |
| `DELETE` | `/api/v1/student/attempts/:attemptId/photos/:photoId` | `STUDENT` | Deletes own answer photo before grace ends (allows replacing photos). |
| `GET` | `/api/v1/answer-photos/:photoId/access` | `ADMIN`, `TEACHER`, `STUDENT` | Issues a 5-minute (`300s`) signed download URL after strict scope check (student own photo only, teacher assigned batch only, Admin all; `403` otherwise, `404` if deleted/cleaned up). |
| `GET` | `/api/v1/{admin,teacher}/assessments/:id/grading/:attemptId` | `ADMIN`, `TEACHER` | Returns per-question manual grading sheet with 5-minute signed student photo URLs, `isLateUpload` flags, `modelAnswer`, `markingChecklist`, and saved grades. |
| `PUT` | `/api/v1/{admin,teacher}/assessments/:id/grading/:attemptId/questions/:questionId` | `ADMIN`, `TEACHER` | Body `{ marksAwarded, comment? }`. Enforces whole-number `0..maxMarks`, recomputes attempt `totalMarks` & `isGraded`, and audit-logs `SUBJECTIVE_GRADE_SAVED`. |

---

## 10. Fees, Manual Payments, Sequential FY Receipts, In-App Reminders & Manager Role (Phase 6: D-39b, D-31a–c, D-25, D-36)
| Method | Path | Access | Description |
|---|---|---|---|
| `POST` | `/api/v1/admin/managers` | `ADMIN` | Creates a `MANAGER` account (ID + temp password, `mustChangePassword = true`, single active session, `MANAGER_CREATED` audit log). |
| `GET/PATCH` | `/api/v1/admin/managers(/:id)` | `ADMIN` | Lists/views/edits Manager accounts (`MANAGER_UPDATED` audit log). |
| `PATCH` | `/api/v1/admin/managers/:id/status` | `ADMIN` | Sets status (`ACTIVE`/`INACTIVE`/`ARCHIVED`), revokes sessions when deactivated/archived (`MANAGER_STATUS_CHANGED` audit log). |
| `POST` | `/api/v1/admin/managers/:id/reset-password` | `ADMIN` | Resets Manager password, forces password change on next sign-in, revokes sessions (`ADMIN_PASSWORD_RESET` audit log). |
| `GET/PUT` | `/api/v1/admin/settings` | `ADMIN` | Reads/updates singleton `InstituteSettings` (`Chemistry Point`, Jhansi address, phones `9336366995` & `8924078524`, optional `gstNumber`; `INSTITUTE_SETTINGS_UPDATED` audit log). Manager refused (`403`). |
| `PUT` | `/api/v1/admin/courses/:courseId/fee-plan` | `ADMIN` | Sets/updates course fee plan (`totalFeePaise`, `instalmentCount`, `dueDayOfMonth` `1..28`; `COURSE_FEE_PLAN_SAVED` audit log). Does not alter existing `FeeAccount` snapshots. Manager refused (`403`). |
| `GET` | `/api/v1/fees/plans` | `ADMIN`, `MANAGER` | Lists all active courses with their current `CourseFeePlan`. |
| `GET` | `/api/v1/fees/students` | `ADMIN`, `MANAGER` | Lists active students with phone, active batches, and suggested courses from active non-Ranker (`NORMAL`) enrolments (`RANKER` batch enrolments create no fee). |
| `POST` | `/api/v1/admin/fees/accounts` | `ADMIN` | Creates a `FeeAccount` snapshot (`studentUserId`, `courseId`, `startMonth` `YYYY-MM`) + equal monthly `FeeInstalment` rows (leftover paise on 1st instalment; `FEE_ACCOUNT_CREATED` audit log). Refuses Ranker-only courses (`400 RANKER_COURSE_NO_FEE`). Manager refused (`403`). |
| `PUT` | `/api/v1/admin/fees/accounts/:accountId/instalments` | `ADMIN` | Edits instalment amounts/due dates; enforces sum == `totalFeePaise` (`400 INSTALMENT_SUM_MISMATCH`) and `amountPaise >= paidPaise` (`FEE_INSTALMENT_UPDATED` audit log). Manager refused (`403`). |
| `GET` | `/api/v1/fees/accounts(/:accountId)` | `ADMIN`, `MANAGER` | Lists/views fee accounts with server-derived `paidPaise`, `outstandingPaise`, instalment statuses (`PAID`, `PARTIAL`, `DUE`, `OVERDUE`), append-only ledger entries, and receipts. |
| `GET` | `/api/v1/fees/lists` | `ADMIN`, `MANAGER` | Returns `dueInNext7Days` and `overdue` instalment lists with student name, ID, course, batch, due date, unpaid amount, and phone. |
| `POST` | `/api/v1/fees/accounts/:accountId/payments` | `ADMIN`, `MANAGER` | Records an append-only `PAYMENT` entry (`amountPaise > 0`, method `CASH`/`UPI`/`BANK_TRANSFER`/`CHEQUE`, `paymentDate` not in future in IST, `idempotencyKey`). Locks `FeeAccount` (`SELECT ... FOR UPDATE`), allocates to oldest unpaid instalments first, refuses overpayment (`400 OVERPAYMENT_NOT_ALLOWED`), issues sequential FY receipt (`CP/2026-27/0001`), and writes `FEE_PAYMENT_RECORDED` (with `actorRole`) & `FEE_RECEIPT_ISSUED`. |
| `POST` | `/api/v1/admin/fees/payments/:paymentId/reverse` | `ADMIN` | Reverses a payment with mandatory `reason`: appends a `REVERSAL` ledger entry, undoes allocations with offsetting rows, marks receipt `REVERSED` (remains visible), and audit-logs `FEE_PAYMENT_REVERSED`. Manager refused (`403`). |
| `GET` | `/api/v1/fees/receipts/:receiptId` | `ADMIN`, `MANAGER`, `STUDENT` | Returns printable receipt data + `InstituteSettings` (shows `gstNumber` only if set). Students can view only their own receipts (`403` for another student's receipt). |
| `GET` | `/api/v1/student/fees` | `STUDENT` | Returns student's own fee accounts, instalment schedule, payment history, receipts, and in-app reminders/warnings (never blocks login). |

---

## 11. Ranker Batch Weekly Planner, Progress Tracking, Weekly Report, Candidates & Teacher Recommendations (Phase 7A: D-32a–c, D-33b, D-30b)
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/student/planner/weeks` | `STUDENT` (Active Ranker Batch only) | Lists student's weekly check-in weeks + current Monday–Sunday in IST (`403 RANKER_ONLY_FEATURE` if student does not have an active enrolment in an active `RANKER` batch). |
| `POST` | `/api/v1/student/planner/check-ins` | `STUDENT` (Active Ranker Batch only) | Submits weekly check-in (`monHours..sunHours` `0..16`, `1..30` student-typed topics with `WEAK`/`OK`/`STRONG` & optional `note`, optional `goalText` max 500 chars, optional `nextTestDate`). Normalizes `weekStartDate` to Monday in IST, enforces 1 check-in per student per week (`409 CHECKIN_ALREADY_EXISTS`), generates deterministic study blocks (`30`/`45`/`60` min, `WEAK=3`/`OK=2`/`STRONG=1`, max 2 blocks/topic/day, end-of-week `STRONG` revision), and audit-logs `RANKER_CHECKIN_SUBMITTED`. |
| `GET` | `/api/v1/student/planner/weeks/:weekStartDate` | `STUDENT` (Active Ranker Batch only) | Returns check-in, topics, tasks with status history, live progress tracking (today's tasks, daily planned vs completed minutes, per-topic completion %, overall weekly completion %), and calculated weekly report. |
| `PATCH` | `/api/v1/student/planner/tasks/:id` | `STUDENT` (Active Ranker Batch only) | Updates own task (`status`: `PENDING`/`COMPLETED`/`SKIPPED`, `durationMinutes` in 15-min increments, `topicName`, `dayIndex` `0..6` within same week). Enforces 16-hour (`960` min) daily cap (`400 DAY_LIMIT_EXCEEDED`), appends `RankerTaskHistory`, and audit-logs `RANKER_TASK_UPDATED`. Teachers/Admin cannot edit a student's plan (`403`). |
| `GET` | `/api/v1/ranker/students/:studentUserId/weeks` | `ADMIN`, `TEACHER`, `STUDENT` | Lists weekly check-in weeks for `studentUserId` (Student: self + active Ranker enrolment only; Teacher: assigned to an active Ranker batch of that student; Admin: any student including historical data after leaving Ranker batch; Manager & others: `403`). |
| `GET` | `/api/v1/ranker/students/:studentUserId/report` | `ADMIN`, `TEACHER`, `STUDENT` | Server-calculated weekly report (`?weekStartDate=YYYY-MM-DD`): overall & per-topic planned vs completed minutes, skipped count, completion %, and daily breakdown. Same visibility rules as `/weeks`. |
| `GET` | `/api/v1/ranker/candidates` | `ADMIN`, `TEACHER` | Staff-only Ranker candidates list (`?batchId=`), sorted by average percentage over **PUBLISHED** assessment results (`assessment.resultsPublished === true`), with `publishedResultCount` (safe `0%` when `0` results, no division by zero). Teacher sees only students of assigned batches (`403` on unassigned `batchId`). Students & Manager get `403`. |
| `POST` | `/api/v1/teacher/ranker/recommendations` | `TEACHER` | Recommends an assigned student for the Ranker Batch with a required `note` (`1..1000` chars), snapshotting `averagePercentage` and `publishedResultCount`, and audit-logging `RANKER_RECOMMENDATION_CREATED`. |
| `GET` | `/api/v1/ranker/recommendations` | `ADMIN`, `TEACHER` | Admin sees all recommendations; Teacher sees own submitted recommendations and their status (`PENDING`, `APPROVED`, `DECLINED`). Students & Manager get `403`. |
| `PATCH` | `/api/v1/admin/ranker/recommendations/:id/decision` | `ADMIN` | Sets recommendation `status` to `APPROVED` or `DECLINED` with optional `decisionNote` (`APPROVED` does not auto-enrol) and audit-logs `RANKER_RECOMMENDATION_DECIDED`. Teacher gets `403`. |

---

## 12. Feedback Form Links & In-App Student Notifications (Phase 7B: D-34, D-26c)
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/admin/feedback-forms` | `ADMIN` | Lists all feedback form links (`active` and `inactive`). Manager, Teacher, and Student get `403`. |
| `POST` | `/api/v1/admin/feedback-forms` | `ADMIN` | Creates a feedback form link (`title`, `url`, optional `description`, `isActive`). Strictly normalizes and validates `https://forms.gle/<id>` or `https://docs.google.com/forms/...` (`400 INVALID_FEEDBACK_URL` for `http:`, `javascript:`, `data:`, look-alike hosts, user-info URLs, non-form Google Docs URLs, or malformed URLs) and audit-logs `FEEDBACK_FORM_CREATED`. |
| `PATCH` | `/api/v1/admin/feedback-forms/:id` | `ADMIN` | Edits or activates/deactivates a feedback form link and audit-logs `FEEDBACK_FORM_UPDATED` / `FEEDBACK_FORM_DEACTIVATED`. |
| `GET` | `/api/v1/student/feedback-forms` | `STUDENT` | Lists only `ACTIVE` feedback form links for all active students (including Ranker students). |
| `GET` | `/api/v1/student/notifications` | `STUDENT` | Lists the authenticated student's own in-app notifications (only for batches where the student holds an `ACTIVE` enrolment, plus account-level fee reminders) and `unreadCount`. Never returns other students' data or unpublished items. |
| `PATCH` | `/api/v1/student/notifications/:id/read` | `STUDENT` | Marks one own notification as read (`readAt = now`) and returns updated `unreadCount` (`403` if notification belongs to another student or a non-active batch). |
| `POST` | `/api/v1/student/notifications/read-all` | `STUDENT` | Marks all unread notifications of the authenticated student as read and returns `unreadCount: 0`. |

---

## 13. Reports & Safe Permanent Delete (Phase 8A: D-30c, D-35, D-37b / D-50b)
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/reports/fees` | `ADMIN`, `MANAGER` | Fee Collection report for date range (`?from=YYYY-MM-DD&to=YYYY-MM-DD`, default: current month in `Asia/Kolkata` IST). Returns `totalCollectedNetPaise` (net of reversals in range), `grossPaymentsPaise`, `reversedInRangePaise`, `numberOfPayments`, `splitByMethod` (`CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`), `totalOutstandingPaise` across all fee accounts, `overdueInstalmentsCount`, `overdueInstalmentsAmountPaise`, and payment rows. Teachers & Students get `403`. |
| `GET` | `/api/v1/reports/fees.csv` | `ADMIN`, `MANAGER` | CSV export of the Fee Collection report for the selected date range with formula-injection escaping (`FEE_REPORT_EXPORTED` audit log). |
| `GET` | `/api/v1/admin/reports/attendance` | `ADMIN` | Per-batch Attendance report over the date range (`?from=&to=` in IST), using the exact Phase 5A student attendance formula `Math.round(((presentCount + lateCount) / totalMarkedRecords) * 100)` (`null` when `totalMarkedRecords === 0`). Reuses `/api/v1/admin/attendance/export.csv` for CSV export. Manager, Teacher, and Student get `403`. |
| `GET` | `/api/v1/admin/reports/tests` | `ADMIN` | Per-batch Tests & Results report over the date range (`?from=&to=` in IST): `publishedAssessmentsCount`, `resultsPublishedAssessmentsCount`, `averagePercentage` over published results (`null` when `0` published results), `attemptedCount`, and `notAttemptedCount`. Manager, Teacher, and Student get `403` (students never see this). |
| `GET` | `/api/v1/admin/reports/people` | `ADMIN` | People report: `studentsPerBatch` (active vs dropped/completed), `studentsPerCourse` (active vs total distinct), and `usersByRoleAndStatus` (`ACTIVE` vs `INACTIVE` vs `ARCHIVED` for `STUDENT`, `TEACHER`, `MANAGER`, `ADMIN`). Manager, Teacher, and Student get `403`. |
| `DELETE` | `/api/v1/admin/users/:id` (and `/admin/students/:id`, `/admin/teachers/:id`, `/admin/managers/:id`) | `ADMIN` | Safe permanent delete for accounts created by mistake (`D-37b / D-50b`). Requires body `{ confirmLoginId, reason }`. Refuses `ADMIN` accounts (`400 ADMIN_DELETE_NOT_ALLOWED`). Refuses `STUDENT`, `TEACHER`, or `MANAGER` accounts that have ANY blocking institute record (`409 CANNOT_DELETE_ACCOUNT_WITH_RECORDS`, instructing Admin to Archive instead). When allowed, records `USER_PERMANENTLY_DELETED` in `AuditLog` with a snapshot of `{ loginId, name, role, reason }` and inserts into `DeletedLoginId` so the login ID can never be reused (`409 LOGIN_ID_TAKEN`). |
