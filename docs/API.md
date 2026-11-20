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
