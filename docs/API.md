# CoachingOS — API Specification (Phases 1 & 2)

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

---

## 3. Teacher Scoped Endpoints (`TEACHER` only, D-08)
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/teacher/batches` | Lists only non-archived batches assigned to the logged-in teacher. |
| `GET` | `/api/v1/teacher/batches/:id` | Returns batch detail & student roster if assigned; `403 FORBIDDEN` if unassigned. |
| `GET` | `/api/v1/teacher/students` | Lists all non-archived students enrolled in the teacher's assigned batches. Optional `?batchId=` (must be assigned, else `403`) and `?q=`. |
| `GET` | `/api/v1/teacher/students/:id` | Returns student detail scoped to the teacher's batches; `403 FORBIDDEN` if student is not in any batch assigned to the teacher. |
| `GET` | `/api/v1/teacher/courses` | Lists courses linked to the teacher's assigned batches. |

---

## 4. Student Scoped Endpoints (`STUDENT` only, D-07, D-09, D-10)
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/student/batches` | Lists batches where the logged-in student holds an `ACTIVE` enrolment. |
| `GET` | `/api/v1/student/batches/:id` | Returns batch detail if the student holds an `ACTIVE` enrolment in it; `403 FORBIDDEN` otherwise. |
| `GET` | `/api/v1/student/courses` | Lists courses derived from the student's `ACTIVE` batch enrolments. |
| `GET` | `/api/v1/student/courses/:id` | Returns course detail if linked to an active batch of the student; `403 FORBIDDEN` otherwise. |
