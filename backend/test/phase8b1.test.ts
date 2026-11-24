import { randomUUID } from 'node:crypto';
import type { Role } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildRoutes, createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

type MatrixRole = 'ANONYMOUS' | Role;
type AccessVerdict = 'ALLOW' | 'DENY';

/**
 * Exhaustive permission matrix for EVERY registered route in `buildRoutes(deps)` (129 routes).
 * If any route is added to `buildRoutes` without being declared here, Test 1 FAILS immediately.
 */
const EXPECTED_ROUTE_MATRIX: Record<string, Record<MatrixRole, AccessVerdict>> = {
  // Health & Readiness (2)
  'GET /health': { ANONYMOUS: 'ALLOW', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /ready': { ANONYMOUS: 'ALLOW', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },

  // Auth & Sessions (8)
  'POST /auth/login': { ANONYMOUS: 'ALLOW', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'POST /auth/refresh': { ANONYMOUS: 'ALLOW', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'POST /auth/logout': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /auth/me': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'PATCH /auth/profile': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'POST /auth/change-password': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /auth/sessions': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'DELETE /auth/sessions/:id': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },

  // Admin Users (7)
  'POST /admin/users': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/users': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/users/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/users/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/users/:id/reset-password': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/users/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/users/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Admin Subjects (4)
  'POST /admin/subjects': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/subjects': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/subjects/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/subjects/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Admin Courses (5)
  'POST /admin/courses': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/courses': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/courses/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/courses/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/courses/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Admin Teachers (7)
  'POST /admin/teachers': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/teachers': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/teachers/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/teachers/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/teachers/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/teachers/:id/assign-batches': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/teachers/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Admin Managers (7)
  'POST /admin/managers': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/managers': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/managers/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/managers/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/managers/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/managers/:id/reset-password': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/managers/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Admin Students & Enrolments (9)
  'POST /admin/students': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/students': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/students/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/students/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/students/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/students/:id/enrolments': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/students/:id/enrolments/:enrolmentId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/students/:id/enrolments/transfer': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/students/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Admin Batches (10)
  'POST /admin/batches': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/batches': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/batches/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/batches/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/batches/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/batches/:id/teachers': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/batches/:id/teachers/:teacherUserId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/batches/:id/courses': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/batches/:id/courses/:courseId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/batches/:id/students': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Academic Portal (9)
  'GET /teacher/batches': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/batches/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/students': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/students/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/courses': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/batches': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/batches/:id': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/courses': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/courses/:id': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Classes & Live Join/Player (15)
  'POST /admin/classes': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/classes': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/classes/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/classes/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/classes/:id/joins': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/classes/:id/publish-recording': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /teacher/classes': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/classes': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/classes/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/classes/:id/status': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/classes/:id/joins': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/classes/:id/publish-recording': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/schedule': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /student/classes/:id/join': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/classes/:id/player': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Study Materials & Signed File Access (12)
  'POST /admin/materials': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/materials': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/materials/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/materials/:id/replace-file': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/materials/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /teacher/materials': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/materials': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/materials/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/materials/:id/replace-file': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'DELETE /teacher/materials/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/materials': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /files/:id/access': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Recorded Lectures (9)
  'POST /admin/lectures': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/lectures': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/lectures/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/lectures/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /teacher/lectures': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/lectures': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/lectures/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'DELETE /teacher/lectures/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/lectures': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Attendance (9)
  'GET /admin/classes/:id/attendance': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PUT /admin/classes/:id/attendance': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/attendance/:recordId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/attendance/export.csv': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /teacher/classes/:id/attendance': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PUT /teacher/classes/:id/attendance': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/attendance/:recordId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/attendance/export.csv': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/attendance': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Assessments (MCQ Tests & Quizzes) (33)
  'POST /admin/assessments': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/assessments': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/assessments/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/assessments/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/assessments/:id/publish': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/assessments/:id/close': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/assessments/:id/questions': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/assessments/:id/questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'DELETE /admin/assessments/:id/questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/assessments/:id/questions/:questionId/image': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/assessments/:id/publish-results': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/assessments/:id/reattempt-grants': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/assessments/:id/results': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/assessments/:id/results.csv': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /teacher/assessments': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/assessments': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/assessments/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/assessments/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/assessments/:id/publish': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/assessments/:id/close': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/assessments/:id/questions': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/assessments/:id/questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'DELETE /teacher/assessments/:id/questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/assessments/:id/questions/:questionId/image': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/assessments/:id/publish-results': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /teacher/assessments/:id/reattempt-grants': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/assessments/:id/results': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/assessments/:id/results.csv': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/assessments': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /student/assessments/:id/start': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/attempts/:attemptId': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PUT /student/attempts/:attemptId/answers': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /student/attempts/:attemptId/submit': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Subjective Assessments & Answer Photos (11)
  'POST /admin/assessments/:id/subjective-questions': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/assessments/:id/subjective-questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/assessments/:id/grading/:attemptId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PUT /admin/assessments/:id/grading/:attemptId/questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /teacher/assessments/:id/subjective-questions': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /teacher/assessments/:id/subjective-questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /teacher/assessments/:id/grading/:attemptId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PUT /teacher/assessments/:id/grading/:attemptId/questions/:questionId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /student/attempts/:attemptId/questions/:questionId/photos': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'DELETE /student/attempts/:attemptId/photos/:photoId': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /answer-photos/:photoId/access': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Fees, Manual Payments, Receipts & Institute Settings (14)
  'GET /admin/settings': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PUT /admin/settings': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PUT /admin/courses/:courseId/fee-plan': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /fees/plans': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /fees/students': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'POST /admin/fees/accounts': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PUT /admin/fees/accounts/:accountId/instalments': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /fees/accounts': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /fees/accounts/:accountId': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /fees/lists': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'POST /fees/accounts/:accountId/payments': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'POST /admin/fees/payments/:paymentId/reverse': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /fees/receipts/:receiptId': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /student/fees': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Ranker Batch Weekly Planner, Reports, Candidates & Teacher Recommendations (10)
  'GET /student/planner/weeks': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /student/planner/check-ins': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /student/planner/weeks/:weekStartDate': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /student/planner/tasks/:id': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /ranker/students/:studentUserId/weeks': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /ranker/students/:studentUserId/report': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /ranker/candidates': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /teacher/ranker/recommendations': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'DENY' },
  'GET /ranker/recommendations': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'ALLOW', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/ranker/recommendations/:id/decision': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },

  // Feedback Forms (4)
  'GET /admin/feedback-forms': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'POST /admin/feedback-forms': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'PATCH /admin/feedback-forms/:id': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /student/feedback-forms': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Student Notifications (3)
  'GET /student/notifications': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'PATCH /student/notifications/:id/read': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },
  'POST /student/notifications/read-all': { ANONYMOUS: 'DENY', STUDENT: 'ALLOW', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'DENY' },

  // Reports (5)
  'GET /reports/fees': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /reports/fees.csv': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'ALLOW', ADMIN: 'ALLOW' },
  'GET /admin/reports/attendance': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/reports/tests': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
  'GET /admin/reports/people': { ANONYMOUS: 'DENY', STUDENT: 'DENY', TEACHER: 'DENY', MANAGER: 'DENY', ADMIN: 'ALLOW' },
};

function samplePath(routePath: string): string {
  return routePath
    .replace(/:weekStartDate/g, '2026-11-23')
    .replace(/:[A-Za-z0-9_]+/g, '00000000-0000-4000-8000-000000000099');
}

describe('Phase 8B-1 — Security Review & Hardening (Permission Matrix, IDOR, Production Config, Headers & Input Hardening)', () => {
  let h: TestHarness;

  beforeAll(async () => {
    h = await createTestHarness();
  });

  beforeEach(async () => {
    await h.resetState();
  });

  afterAll(async () => {
    await h.cleanup();
  });

  async function loginAs(loginId: string, password = 'Password123!') {
    const res = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId, password })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  it('1. Exhaustive Permission Matrix: EVERY registered route in buildRoutes is declared in EXPECTED_ROUTE_MATRIX, matches its declarative access rule for ANONYMOUS/STUDENT/TEACHER/MANAGER/ADMIN, and live HTTP requests enforce 401 for anonymous and 403 for every denied role', async () => {
    const routes = buildRoutes({
      env: h.env,
      prisma: h.prisma,
      redis: h.redis,
      logger: createLogger('silent'),
    });

    const registeredKeys = routes.map((r) => `${r.method.toUpperCase()} ${r.path}`);
    const matrixKeys = Object.keys(EXPECTED_ROUTE_MATRIX);

    // 1. Fail if any registered route is missing from the permission matrix, or if a stale route exists in the matrix
    const missingFromMatrix = registeredKeys.filter((k) => !EXPECTED_ROUTE_MATRIX[k]);
    const extraInMatrix = matrixKeys.filter((k) => !registeredKeys.includes(k));
    expect(missingFromMatrix, `Routes missing from EXPECTED_ROUTE_MATRIX: ${missingFromMatrix.join(', ')}`).toEqual([]);
    expect(extraInMatrix, `Stale routes in EXPECTED_ROUTE_MATRIX: ${extraInMatrix.join(', ')}`).toEqual([]);

    // 2. Verify declarative RouteDef.access matches EXPECTED_ROUTE_MATRIX for every route and role
    const allRoles: Role[] = ['STUDENT', 'TEACHER', 'MANAGER', 'ADMIN'];
    for (const r of routes) {
      const key = `${r.method.toUpperCase()} ${r.path}`;
      const expected = EXPECTED_ROUTE_MATRIX[key]!;

      if (r.access.kind === 'public') {
        expect(expected.ANONYMOUS, `${key} ANONYMOUS`).toBe('ALLOW');
      } else {
        expect(expected.ANONYMOUS, `${key} ANONYMOUS`).toBe('DENY');
        for (const role of allRoles) {
          const actualVerdict: AccessVerdict = r.access.roles.includes(role) ? 'ALLOW' : 'DENY';
          expect(actualVerdict, `${key} ${role}`).toBe(expected[role]);
        }
      }
    }

    // 3. Seed one ACTIVE user for each role (with a Ranker enrolment for the student so Ranker-only routes don't return 403 RANKER_ONLY_FEATURE for STUDENT)
    await seedUser(h.prisma, { loginId: 'ADM-MTX', role: 'ADMIN', name: 'Admin Matrix', password: 'Password123!' });
    await seedUser(h.prisma, { loginId: 'MGR-MTX', role: 'MANAGER', name: 'Manager Matrix', password: 'Password123!' });
    await seedUser(h.prisma, { loginId: 'TCH-MTX', role: 'TEACHER', name: 'Teacher Matrix', password: 'Password123!' });
    const stu = await seedUser(h.prisma, { loginId: 'STU-MTX', role: 'STUDENT', name: 'Student Matrix', password: 'Password123!' });

    const rankerBatch = await h.prisma.batch.create({
      data: {
        name: 'Ranker Matrix',
        code: 'RNK-MTX',
        codeNormalized: 'rnk-mtx',
        type: 'RANKER',
        examTrack: 'JEE',
      },
    });
    await h.prisma.enrolment.create({
      data: {
        studentUserId: stu.id,
        batchId: rankerBatch.id,
        status: 'ACTIVE',
      },
    });

    const tokens: Record<Role, string> = {
      ADMIN: await loginAs('ADM-MTX'),
      MANAGER: await loginAs('MGR-MTX'),
      TEACHER: await loginAs('TCH-MTX'),
      STUDENT: await loginAs('STU-MTX'),
    };

    // 4. Execute live HTTP probes across all 129 routes for ANONYMOUS and all denied roles
    for (const r of routes) {
      const key = `${r.method.toUpperCase()} ${r.path}`;
      const expected = EXPECTED_ROUTE_MATRIX[key]!;
      const url = `/api/v1${samplePath(r.path)}`;

      // Skip POST /auth/logout during the loop so we don't revoke our active test tokens mid-loop (verified separately below)
      if (key === 'POST /auth/logout') continue;

      if (expected.ANONYMOUS === 'DENY') {
        const anonRes = await request(h.app)[r.method](url);
        expect(anonRes.status, `Anonymous call to ${key} must be 401`).toBe(401);
        expect(anonRes.body.code).toBe('UNAUTHENTICATED');
      }

      for (const role of allRoles) {
        if (expected[role] === 'DENY') {
          const deniedRes = await request(h.app)[r.method](url).set('Authorization', `Bearer ${tokens[role]}`);
          expect(deniedRes.status, `${role} call to ${key} must be 403`).toBe(403);
          expect(deniedRes.body.code).toBe('FORBIDDEN');
        }
      }
    }

    // Verify POST /auth/logout denies anonymous (401) and allows an authenticated role (200)
    const anonLogout = await request(h.app).post('/api/v1/auth/logout');
    expect(anonLogout.status).toBe(401);
    const okLogout = await request(h.app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tokens.MANAGER}`);
    expect(okLogout.status).toBe(200);
  });

  it('2. Cross-entity IDOR & Ownership Matrix: every ID-parameterized route refuses cross-student, unassigned-teacher, and cross-session access, and returns 404 (never 400/500) on malformed UUID parameters', async () => {
    const admin = await seedUser(h.prisma, { loginId: 'ADM-IDOR', role: 'ADMIN', name: 'Admin IDOR', password: 'Password123!' });
    const tchAssigned = await seedUser(h.prisma, { loginId: 'TCH-A', role: 'TEACHER', name: 'Teacher A', password: 'Password123!' });
    await seedUser(h.prisma, { loginId: 'TCH-B', role: 'TEACHER', name: 'Teacher B (Unassigned)', password: 'Password123!' });
    const stuA = await seedUser(h.prisma, { loginId: 'STU-A', role: 'STUDENT', name: 'Student A', password: 'Password123!' });
    const stuB = await seedUser(h.prisma, { loginId: 'STU-B', role: 'STUDENT', name: 'Student B (Other Batch)', password: 'Password123!' });

    const subject = await h.prisma.subject.create({
      data: { name: 'Chemistry', nameNormalized: 'chemistry' },
    });
    const courseA = await h.prisma.course.create({
      data: { title: 'Course A', subjectId: subject.id },
    });
    const batchA = await h.prisma.batch.create({
      data: {
        name: 'Batch A (Ranker)',
        code: 'BATCH-A',
        codeNormalized: 'batch-a',
        type: 'RANKER',
        examTrack: 'JEE',
      },
    });
    const batchB = await h.prisma.batch.create({
      data: {
        name: 'Batch B (Normal)',
        code: 'BATCH-B',
        codeNormalized: 'batch-b',
        type: 'NORMAL',
        examTrack: 'JEE',
      },
    });

    await h.prisma.batchCourse.create({ data: { batchId: batchA.id, courseId: courseA.id } });
    await h.prisma.batchTeacher.create({ data: { batchId: batchA.id, teacherUserId: tchAssigned.id } });
    await h.prisma.enrolment.createMany({
      data: [
        { studentUserId: stuA.id, batchId: batchA.id, status: 'ACTIVE' },
        { studentUserId: stuB.id, batchId: batchB.id, status: 'ACTIVE' },
      ],
    });

    // Seed entities in Batch A owned by Student A / Teacher A
    const clsA = await h.prisma.classSession.create({
      data: {
        batchId: batchA.id,
        courseId: courseA.id,
        teacherUserId: tchAssigned.id,
        title: 'Live Class A',
        classType: 'LIVE',
        status: 'LIVE',
        isPublished: true,
        youtubeVideoId: 'dQw4w9WgXcQ',
        scheduledStart: new Date(Date.now() - 10 * 60_000),
        scheduledEnd: new Date(Date.now() + 50 * 60_000),
      },
    });
    const attRecA = await h.prisma.attendanceRecord.create({
      data: {
        classId: clsA.id,
        studentUserId: stuA.id,
        status: 'PRESENT',
        markedById: tchAssigned.id,
      },
    });
    const matA = await h.prisma.studyMaterial.create({
      data: {
        title: 'Material A',
        batchId: batchA.id,
        courseId: courseA.id,
        uploadedById: tchAssigned.id,
        bucket: 'test-bucket',
        storagePath: 'materials/mat-a.pdf',
        originalName: 'mat-a.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 512,
        isPublished: true,
      },
    });
    const lecA = await h.prisma.recordedLecture.create({
      data: {
        title: 'Lecture A',
        batchId: batchA.id,
        courseId: courseA.id,
        uploadedById: tchAssigned.id,
        youtubeVideoId: 'dQw4w9WgXcQ',
        isPublished: true,
      },
    });
    const assessA = await h.prisma.assessment.create({
      data: {
        batchId: batchA.id,
        courseId: courseA.id,
        createdById: tchAssigned.id,
        type: 'SUBJECTIVE',
        title: 'Subjective A',
        status: 'PUBLISHED',
        startAt: new Date(Date.now() - 10 * 60_000),
        endAt: new Date(Date.now() + 50 * 60_000),
        durationMinutes: 60,
        graceMinutes: 15,
        marksPerCorrect: 5,
      },
    });
    const qA = await h.prisma.assessmentQuestion.create({
      data: {
        assessmentId: assessA.id,
        orderIndex: 1,
        prompt: 'Explain Nernst equation',
        options: [],
        correctOptionIndex: 0,
        marks: 5,
      },
    });
    const attemptA = await h.prisma.assessmentAttempt.create({
      data: {
        assessmentId: assessA.id,
        studentUserId: stuA.id,
        attemptNumber: 1,
        status: 'IN_PROGRESS',
        deadlineAt: new Date(Date.now() + 60 * 60_000),
      },
    });
    const photoA = await h.prisma.subjectiveAnswerPhoto.create({
      data: {
        attemptId: attemptA.id,
        questionId: qA.id,
        bucket: 'test-bucket',
        storagePath: 'answer-sheets/photo-a.jpg',
        originalName: 'photo-a.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1024,
      },
    });

    const feeAccA = await h.prisma.feeAccount.create({
      data: {
        studentUserId: stuA.id,
        courseId: courseA.id,
        startMonth: '2026-11',
        totalFeePaise: 100_000,
        instalmentCount: 1,
        dueDayOfMonth: 10,
        createdById: admin.id,
      },
    });
    const ledgerA = await h.prisma.feeLedgerEntry.create({
      data: {
        feeAccountId: feeAccA.id,
        kind: 'PAYMENT',
        amountPaise: 50_000,
        method: 'UPI',
        paymentDate: '2026-11-20',
        balanceAfterPaise: 50_000,
        actorUserId: admin.id,
        actorRole: 'ADMIN',
        actorName: admin.name,
        actorLoginId: admin.loginId,
      },
    });
    const receiptA = await h.prisma.feeReceipt.create({
      data: {
        receiptNumber: 'CP/2026-27/9999',
        financialYear: '2026-27',
        sequenceNumber: 9999,
        feeAccountId: feeAccA.id,
        paymentEntryId: ledgerA.id,
        status: 'ISSUED',
        studentName: stuA.name,
        studentLoginId: stuA.loginId,
        courseTitle: courseA.title,
        amountPaise: 50_000,
        method: 'UPI',
        paymentDate: '2026-11-20',
        balanceAfterPaise: 50_000,
        receivedByName: admin.name,
        receivedByLoginId: admin.loginId,
        receivedByRole: 'ADMIN',
      },
    });

    const checkInA = await h.prisma.rankerWeeklyCheckIn.create({
      data: {
        studentUserId: stuA.id,
        weekStartDate: '2026-11-23',
        weekEndDate: '2026-11-29',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 0,
      },
    });
    const taskA = await h.prisma.rankerPlanTask.create({
      data: {
        checkInId: checkInA.id,
        studentUserId: stuA.id,
        dayIndex: 0,
        dateIst: '2026-11-23',
        sortOrder: 1,
        topicName: 'Electrochemistry',
        level: 'WEAK',
        durationMinutes: 45,
        plannedMinutes: 45,
        isRevision: false,
        reasonText: 'Marked weak',
      },
    });
    const notifA = await h.prisma.notification.create({
      data: {
        studentUserId: stuA.id,
        batchId: batchA.id,
        kind: 'UPCOMING_CLASS',
        title: 'Upcoming class',
        body: 'Starts soon',
        link: '/student/schedule',
        reference: clsA.id,
        dedupeKey: `UPCOMING_CLASS:${clsA.id}`,
      },
    });

    const tokenAdmin = await loginAs('ADM-IDOR');
    const tokenTchB = await loginAs('TCH-B');
    const tokenStuA = await loginAs('STU-A');
    const tokenStuB = await loginAs('STU-B');

    // A. Cross-session IDOR: Student B cannot revoke Student A's session
    const stuASessions = await request(h.app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${tokenStuA}`)
      .expect(200);
    const stuASessionId = stuASessions.body.data[0].id as string;
    await request(h.app)
      .delete(`/api/v1/auth/sessions/${stuASessionId}`)
      .set('Authorization', `Bearer ${tokenStuB}`)
      .expect(404);

    // B. Cross-student IDOR: Student B cannot access Batch A, Course A, Class A, Material A, Assessment A, Attempt A, Photo A, Receipt A, Task A, Planner Report A, or Notification A
    await request(h.app).get(`/api/v1/student/batches/${batchA.id}`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/student/courses/${courseA.id}`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).post(`/api/v1/student/classes/${clsA.id}/join`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/student/classes/${clsA.id}/player`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/files/${matA.id}/access`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).post(`/api/v1/student/assessments/${assessA.id}/start`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/student/attempts/${attemptA.id}`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app)
      .put(`/api/v1/student/attempts/${attemptA.id}/answers`)
      .set('Authorization', `Bearer ${tokenStuB}`)
      .send({ answers: [{ questionId: qA.id, selectedOptionIndex: 0 }] })
      .expect(403);
    await request(h.app).post(`/api/v1/student/attempts/${attemptA.id}/submit`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).delete(`/api/v1/student/attempts/${attemptA.id}/photos/${photoA.id}`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/answer-photos/${photoA.id}/access`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/fees/receipts/${receiptA.id}`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/ranker/students/${stuA.id}/weeks`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).get(`/api/v1/ranker/students/${stuA.id}/report`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);
    await request(h.app).patch(`/api/v1/student/notifications/${notifA.id}/read`).set('Authorization', `Bearer ${tokenStuB}`).expect(403);

    // Even if Student B is enrolled in a Ranker batch, Student B cannot patch Student A's planner task (returns 404)
    await h.prisma.batch.update({ where: { id: batchB.id }, data: { type: 'RANKER' } });
    await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${taskA.id}`)
      .set('Authorization', `Bearer ${tokenStuB}`)
      .send({ status: 'COMPLETED' })
      .expect(404);

    // C. Unassigned-teacher IDOR: Teacher B (not assigned to Batch A) is denied (403) on all Batch A resources
    await request(h.app).get(`/api/v1/teacher/batches/${batchA.id}`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/teacher/students/${stuA.id}`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).patch(`/api/v1/teacher/classes/${clsA.id}`).set('Authorization', `Bearer ${tokenTchB}`).send({ title: 'Hijack' }).expect(403);
    await request(h.app).patch(`/api/v1/teacher/classes/${clsA.id}/status`).set('Authorization', `Bearer ${tokenTchB}`).send({ status: 'COMPLETED' }).expect(403);
    await request(h.app).get(`/api/v1/teacher/classes/${clsA.id}/joins`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).post(`/api/v1/teacher/classes/${clsA.id}/publish-recording`).set('Authorization', `Bearer ${tokenTchB}`).send({}).expect(403);
    await request(h.app).patch(`/api/v1/teacher/materials/${matA.id}`).set('Authorization', `Bearer ${tokenTchB}`).send({ title: 'Hijack' }).expect(403);
    await request(h.app).delete(`/api/v1/teacher/materials/${matA.id}`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/files/${matA.id}/access`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).patch(`/api/v1/teacher/lectures/${lecA.id}`).set('Authorization', `Bearer ${tokenTchB}`).send({ title: 'Hijack' }).expect(403);
    await request(h.app).delete(`/api/v1/teacher/lectures/${lecA.id}`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/teacher/classes/${clsA.id}/attendance`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app)
      .put(`/api/v1/teacher/classes/${clsA.id}/attendance`)
      .set('Authorization', `Bearer ${tokenTchB}`)
      .send({ records: [{ studentUserId: stuA.id, status: 'PRESENT' }] })
      .expect(403);
    await request(h.app)
      .patch(`/api/v1/teacher/attendance/${attRecA.id}`)
      .set('Authorization', `Bearer ${tokenTchB}`)
      .send({ status: 'ABSENT', reason: 'Hijack attempt' })
      .expect(403);
    await request(h.app).get(`/api/v1/teacher/assessments/${assessA.id}`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).patch(`/api/v1/teacher/assessments/${assessA.id}`).set('Authorization', `Bearer ${tokenTchB}`).send({ title: 'Hijack' }).expect(403);
    await request(h.app).post(`/api/v1/teacher/assessments/${assessA.id}/publish`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).post(`/api/v1/teacher/assessments/${assessA.id}/close`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/teacher/assessments/${assessA.id}/results`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/teacher/assessments/${assessA.id}/results.csv`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/teacher/assessments/${assessA.id}/grading/${attemptA.id}`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app)
      .put(`/api/v1/teacher/assessments/${assessA.id}/grading/${attemptA.id}/questions/${qA.id}`)
      .set('Authorization', `Bearer ${tokenTchB}`)
      .send({ marksAwarded: 5 })
      .expect(403);
    await request(h.app).get(`/api/v1/answer-photos/${photoA.id}/access`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/ranker/students/${stuA.id}/weeks`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app).get(`/api/v1/ranker/students/${stuA.id}/report`).set('Authorization', `Bearer ${tokenTchB}`).expect(403);
    await request(h.app)
      .post('/api/v1/teacher/ranker/recommendations')
      .set('Authorization', `Bearer ${tokenTchB}`)
      .send({ studentUserId: stuA.id, note: 'Unassigned recommendation attempt' })
      .expect(403);

    // D. Malformed UUID path parameters return 404 NOT_FOUND cleanly across feedback, notifications, and ranker routes
    await request(h.app)
      .patch('/api/v1/admin/feedback-forms/not-a-uuid')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ title: 'Updated' })
      .expect(404);
    await request(h.app)
      .patch('/api/v1/student/notifications/not-a-uuid/read')
      .set('Authorization', `Bearer ${tokenStuA}`)
      .expect(404);
    await request(h.app)
      .patch('/api/v1/student/planner/tasks/not-a-uuid')
      .set('Authorization', `Bearer ${tokenStuA}`)
      .send({ status: 'COMPLETED' })
      .expect(404);
    await request(h.app)
      .get('/api/v1/ranker/students/not-a-uuid/weeks')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(404);
    await request(h.app)
      .get('/api/v1/ranker/students/not-a-uuid/report')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(404);
    await request(h.app)
      .patch('/api/v1/admin/ranker/recommendations/not-a-uuid/decision')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ status: 'APPROVED' })
      .expect(404);
  });

  it('3. Production Configuration Hardening: NODE_ENV=production refuses development/placeholder secrets, repeated-character secrets, COOKIE_SECURE=false, and non-HTTPS CLIENT_ORIGIN, and accepts a strong production configuration', () => {
    const baseProdEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      PORT: '5000',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/coachingos',
      REDIS_URL: 'redis://redis.example.com:6379/0',
      JWT_ACCESS_SECRET: 'v9K#mP2$xL8@qR5!wZ3&nF7*tB4^yH6_uJ1+cN0',
      CLIENT_ORIGIN: 'https://portal.chemistrypoint.in',
      COOKIE_SECURE: 'true',
      TRUST_PROXY: '1',
    };

    // Valid production config succeeds
    const valid = loadEnv(baseProdEnv);
    expect(valid.NODE_ENV).toBe('production');
    expect(valid.COOKIE_SECURE).toBe(true);
    expect(valid.TRUST_PROXY).toBe(1);

    // 1. Placeholder / dev JWT_ACCESS_SECRET refused in production
    expect(() =>
      loadEnv({
        ...baseProdEnv,
        JWT_ACCESS_SECRET: 'CHANGE_ME_TO_A_RANDOM_SECRET_OF_AT_LEAST_32_CHARS',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/i);

    expect(() =>
      loadEnv({
        ...baseProdEnv,
        JWT_ACCESS_SECRET: 'coachingos-test-secret-at-least-32-chars!!',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/i);

    expect(() =>
      loadEnv({
        ...baseProdEnv,
        JWT_ACCESS_SECRET: 'a'.repeat(40),
      }),
    ).toThrow(/JWT_ACCESS_SECRET/i);

    // 2. Placeholder SUPABASE_SERVICE_ROLE_KEY refused in production
    expect(() =>
      loadEnv({
        ...baseProdEnv,
        SUPABASE_SERVICE_ROLE_KEY: 'CHANGE_ME_TO_YOUR_SUPABASE_SERVICE_ROLE_KEY',
      }),
    ).toThrow(/SUPABASE_SERVICE_ROLE_KEY/i);

    // 3. COOKIE_SECURE=false refused in production
    expect(() =>
      loadEnv({
        ...baseProdEnv,
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/i);

    // 4. Non-HTTPS CLIENT_ORIGIN refused in production
    expect(() =>
      loadEnv({
        ...baseProdEnv,
        CLIENT_ORIGIN: 'http://portal.chemistrypoint.in',
      }),
    ).toThrow(/CLIENT_ORIGIN/i);

    expect(() =>
      loadEnv({
        ...baseProdEnv,
        CLIENT_ORIGIN: '*',
      }),
    ).toThrow(/CLIENT_ORIGIN/i);
  });

  it('4. TRUST_PROXY & Security Headers: TRUST_PROXY=1 makes per-IP login rate limiter key on X-Forwarded-For client IP; Helmet sets CSP frame-ancestors none, X-Content-Type-Options nosniff, and hides X-Powered-By; JSON body >100kb is rejected with 413 and stack traces/SQL are never leaked', async () => {
    const proxyApp = createApp({
      env: { ...h.env, TRUST_PROXY: 1, LOGIN_IP_MAX_FAILURES: 10 },
      prisma: h.prisma,
      redis: h.redis,
      logger: createLogger('silent'),
    });

    await seedUser(h.prisma, {
      loginId: 'STU-PROXY',
      role: 'STUDENT',
      name: 'Proxy Test Student',
      password: 'Password123!',
    });

    // 1. Exhaust 10 failed logins from client IP 203.0.113.10 behind reverse proxy
    for (let i = 0; i < 10; i++) {
      const failRes = await request(proxyApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ loginId: 'STU-PROXY', password: 'WrongPassword!' });
      expect(failRes.status).toBe(401);
    }

    // 11th attempt from 203.0.113.10 is rate-limited (429)
    const blockedRes = await request(proxyApp)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ loginId: 'STU-PROXY', password: 'Password123!' });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body.code).toBe('RATE_LIMITED');

    // Meanwhile, a different client IP (198.51.100.22) behind the same proxy is NOT blocked
    const otherIpRes = await request(proxyApp)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.22')
      .send({ loginId: 'STU-PROXY', password: 'Password123!' });
    expect(otherIpRes.status).toBe(200);

    // 2. Verify security headers on API responses
    expect(otherIpRes.headers['x-powered-by']).toBeUndefined();
    expect(otherIpRes.headers['x-content-type-options']).toBe('nosniff');
    expect(otherIpRes.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(otherIpRes.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(otherIpRes.headers['x-request-id']).toBeTruthy();

    // 3. Oversized JSON payload (>100 KB) is rejected with 413 without leaking stack traces
    const hugeRes = await request(proxyApp)
      .post('/api/v1/auth/login')
      .send({ loginId: 'STU-PROXY', password: 'x'.repeat(120_000) });
    expect(hugeRes.status).toBe(413);
    expect(hugeRes.body.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(hugeRes.body)).not.toMatch(/at\s+|node_modules|SELECT\s+/i);

    // 4. Unknown query parameters on hardened fee & report endpoints are rejected with 400 VALIDATION_ERROR
    await seedUser(h.prisma, {
      loginId: 'ADM-HDR',
      role: 'ADMIN',
      name: 'Admin Header',
      password: 'Password123!',
    });
    const adminToken = await loginAs('ADM-HDR');

    const badFeeQuery = await request(h.app)
      .get('/api/v1/fees/accounts?todayIst=not-a-date')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badFeeQuery.status).toBe(400);
    expect(badFeeQuery.body.code).toBe('VALIDATION_ERROR');

    const extraReportQuery = await request(h.app)
      .get('/api/v1/reports/fees?unexpectedParam=1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(extraReportQuery.status).toBe(400);
    expect(extraReportQuery.body.code).toBe('VALIDATION_ERROR');

    // 5. Fee report CSV formula-injection escaping: leading '=', '+', '-', '@' cells are prefixed with "'"
    const sub = await h.prisma.subject.create({
      data: { name: `Chem-${randomUUID().slice(0, 6)}`, nameNormalized: `chem-${randomUUID().slice(0, 6)}` },
    });
    const course = await h.prisma.course.create({
      data: { title: '=CMD|"/C calc"!A0', subjectId: sub.id },
    });
    const stuFormula = await seedUser(h.prisma, {
      loginId: 'STU-CSV-8B',
      role: 'STUDENT',
      name: '@SUM(1+1)',
      password: 'Password123!',
    });
    const feeAcc = await h.prisma.feeAccount.create({
      data: {
        studentUserId: stuFormula.id,
        courseId: course.id,
        startMonth: '2026-11',
        totalFeePaise: 50_000,
        instalmentCount: 1,
        dueDayOfMonth: 10,
        createdById: stuFormula.id,
      },
    });
    await h.prisma.feeInstalment.create({
      data: {
        feeAccountId: feeAcc.id,
        instalmentNumber: 1,
        dueDate: '2026-11-10',
        amountPaise: 50_000,
      },
    });
    await request(h.app)
      .post(`/api/v1/fees/accounts/${feeAcc.id}/payments?todayIst=2026-11-24`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        amountPaise: 50_000,
        method: 'UPI',
        paymentDate: '2026-11-20',
        reference: '+HYPERLINK("http://evil.example")',
      })
      .expect(201);

    const csvRes = await request(h.app)
      .get('/api/v1/reports/fees.csv?from=2026-11-01&to=2026-11-30&todayIst=2026-11-24')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(csvRes.text).toContain("'@SUM(1+1)");
    expect(csvRes.text).toContain('\'=CMD|""/C calc""!A0');
    expect(csvRes.text).toContain('\'+HYPERLINK(""http://evil.example"")');
  });
});
