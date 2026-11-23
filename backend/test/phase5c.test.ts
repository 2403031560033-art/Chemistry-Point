import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SIGNED_URL_EXPIRES_IN_SECONDS } from '../src/lib/file-validation.js';
import { SupabaseStorageClient, type StorageProvider } from '../src/lib/supabase-storage.js';
import { cleanupExpiredAnswerPhotos } from '../src/modules/assessments/assessments.cleanup.js';
import { sweepExpiredAttempts } from '../src/modules/assessments/assessments.grading.js';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const rootEnvPath = resolve(testDir, '../../.env');

function readRootDotEnv(): Record<string, string> {
  try {
    const raw = readFileSync(rootEnvPath, 'utf8');
    const out: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0) {
        const k = trimmed.slice(0, eq).trim();
        const v = trimmed
          .slice(eq + 1)
          .replace(/#.*$/, '')
          .trim()
          .replace(/^[<'"\s]+|[>'"\s]+$/g, '');
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

class MemoryStorageProvider implements StorageProvider {
  public readonly bucket = 'test-materials-bucket';
  public readonly objects = new Map<string, { body: Buffer; mimeType: string }>();
  public readonly failDeletePaths = new Set<string>();
  public deleteAttempts = 0;

  async uploadObject(path: string, body: Buffer, mimeType: string): Promise<void> {
    this.objects.set(path, { body: Buffer.from(body), mimeType });
  }

  async deleteObject(path: string): Promise<void> {
    this.deleteAttempts += 1;
    if (this.failDeletePaths.has(path)) {
      throw new Error(`Simulated storage delete failure for ${path}`);
    }
    this.objects.delete(path);
  }

  async createSignedDownloadUrl(
    path: string,
    expiresInSeconds = SIGNED_URL_EXPIRES_IN_SECONDS,
  ): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    return {
      signedUrl: `https://storage.example.test/object/sign/${this.bucket}/${path}?exp=${expiresInSeconds}`,
      expiresInSeconds,
    };
  }
}

// Valid minimal PNG (1x1 transparent) & JPG (SOI + EOI) buffers
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);
const VALID_JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const FAKE_EXE_AS_JPG = Buffer.from('MZ\x90\x00This is a fake exe renamed to jpg');

describe('Phase 5C — Subjective Image-Answer Tests, Manual Grading & 60-Day Photo Cleanup', () => {
  let h: TestHarness;
  let memStorage: MemoryStorageProvider;

  beforeAll(async () => {
    memStorage = new MemoryStorageProvider();
    h = await createTestHarness({}, memStorage);
  });

  beforeEach(async () => {
    memStorage.objects.clear();
    memStorage.failDeletePaths.clear();
    memStorage.deleteAttempts = 0;
    await h.resetState();
  });

  afterAll(async () => {
    await h.cleanup();
  });

  async function loginAs(loginId: string, password: string) {
    const res = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId, password })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  async function setupWorld() {
    await seedUser(h.prisma, {
      loginId: 'CP-ADM-001',
      name: 'Admin',
      role: 'ADMIN',
      password: 'Password123!',
    });
    const adminToken = await loginAs('CP-ADM-001', 'Password123!');

    const subjRes = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Chemistry' })
      .expect(201);
    const subjectId = subjRes.body.data.id as string;

    const courseRes = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Class 12 Boards Chemistry', subjectId })
      .expect(201);
    const courseId = courseRes.body.data.id as string;

    const t1Res = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'TCH-5C1',
        name: 'Teacher Assigned',
        initialPassword: 'Password123!',
        subjectId,
      })
      .expect(201);
    await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'TCH-5C2',
        name: 'Teacher Other',
        initialPassword: 'Password123!',
        subjectId,
      })
      .expect(201);

    const b1Res = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Class 12 Boards Batch',
        code: 'BRD-12',
        examTrack: 'BOARDS',
        courseIds: [courseId],
        teacherIds: [t1Res.body.data.id],
      })
      .expect(201);
    const boardsBatchId = b1Res.body.data.id as string;

    const s1Res = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'STU-5C1',
        name: 'Student One',
        initialPassword: 'Password123!',
        batchIds: [boardsBatchId],
      })
      .expect(201);
    const s2Res = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'STU-5C2',
        name: 'Student Two',
        initialPassword: 'Password123!',
        batchIds: [boardsBatchId],
      })
      .expect(201);

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    const teacherToken = await loginAs('TCH-5C1', 'Password123!');
    const otherTeacherToken = await loginAs('TCH-5C2', 'Password123!');
    const student1Token = await loginAs('STU-5C1', 'Password123!');
    const student2Token = await loginAs('STU-5C2', 'Password123!');

    return {
      adminToken,
      teacherToken,
      otherTeacherToken,
      student1Token,
      student2Token,
      student1Id: s1Res.body.data.id as string,
      student2Id: s2Res.body.data.id as string,
      boardsBatchId,
      courseId,
    };
  }

  it('1. Model answer & marking checklist are visible to teacher/Admin but NEVER appear in any student API response', async () => {
    const w = await setupWorld();
    const startAt = new Date(Date.now() - 5 * 60_000).toISOString();

    const created = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        type: 'SUBJECTIVE',
        title: 'Electrochemistry Subjective Test',
        batchId: w.boardsBatchId,
        courseId: w.courseId,
        startAt,
        durationMinutes: 60,
      })
      .expect(201);
    const assessmentId = created.body.data.id as string;
    expect(created.body.data.graceMinutes).toBe(15);

    const SECRET_MODEL = 'SECRET_MODEL_ANSWER_NERNST_DERIVATION_XYZ';
    const SECRET_CHECKLIST = 'SECRET_CHECKLIST_2_MARKS_EQUATION_3_MARKS_UNITS';

    const qRes = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        prompt: 'Derive the Nernst equation for a single electrode.',
        maxMarks: 5,
        modelAnswer: SECRET_MODEL,
        markingChecklist: SECRET_CHECKLIST,
      })
      .expect(201);
    const questionId = qRes.body.data.id as string;

    // Staff sees modelAnswer and markingChecklist
    const staffGet = await request(h.app)
      .get(`/api/v1/teacher/assessments/${assessmentId}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);
    expect(staffGet.body.data.questions[0].modelAnswer).toBe(SECRET_MODEL);
    expect(staffGet.body.data.questions[0].markingChecklist).toBe(SECRET_CHECKLIST);

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    // Student list
    const sList = await request(h.app)
      .get('/api/v1/student/assessments')
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    expect(JSON.stringify(sList.body)).not.toContain('modelAnswer');
    expect(JSON.stringify(sList.body)).not.toContain('markingChecklist');
    expect(JSON.stringify(sList.body)).not.toContain(SECRET_MODEL);
    expect(JSON.stringify(sList.body)).not.toContain(SECRET_CHECKLIST);

    // Student start attempt
    const sStart = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    expect(JSON.stringify(sStart.body)).not.toContain('modelAnswer');
    expect(JSON.stringify(sStart.body)).not.toContain('markingChecklist');
    expect(JSON.stringify(sStart.body)).not.toContain(SECRET_MODEL);
    expect(JSON.stringify(sStart.body)).not.toContain(SECRET_CHECKLIST);
    const attemptId = sStart.body.data.attempt.id as string;

    // Upload a photo, submit, grade, publish, check student attempt response again
    await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_PNG, 'ans1.png')
      .expect(201);

    const sSubmit = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    expect(JSON.stringify(sSubmit.body)).not.toContain(SECRET_MODEL);
    expect(JSON.stringify(sSubmit.body)).not.toContain(SECRET_CHECKLIST);

    await request(h.app)
      .put(`/api/v1/teacher/assessments/${assessmentId}/grading/${attemptId}/questions/${questionId}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ marksAwarded: 4, comment: 'Clear derivation, minor unit slip.' })
      .expect(200);

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish-results`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    const sAfterPublish = await request(h.app)
      .get(`/api/v1/student/attempts/${attemptId}`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    const bodyStr = JSON.stringify(sAfterPublish.body);
    expect(bodyStr).not.toContain('modelAnswer');
    expect(bodyStr).not.toContain('markingChecklist');
    expect(bodyStr).not.toContain(SECRET_MODEL);
    expect(bodyStr).not.toContain(SECRET_CHECKLIST);
    expect(sAfterPublish.body.data.result.totalMarks).toBe(4);
    expect(sAfterPublish.body.data.result.questionGrades[0].comment).toBe(
      'Clear derivation, minor unit slip.',
    );
  });

  it('2. Upload allowed in test window (isLateUpload=false) and 15-min grace period (isLateUpload=true), refused after grace ends with idempotent auto-close', async () => {
    const w = await setupWorld();
    // Test window currently open: started 10m ago, 30m duration (ends in 20m, grace ends in 35m)
    const startAt = new Date(Date.now() - 10 * 60_000);
    const created = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        type: 'SUBJECTIVE',
        title: 'Grace Period Test',
        batchId: w.boardsBatchId,
        courseId: w.courseId,
        startAt: startAt.toISOString(),
        durationMinutes: 30,
      })
      .expect(201);
    const assessmentId = created.body.data.id as string;

    const qRes = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ prompt: 'Explain Kohlrausch law.', maxMarks: 5 })
      .expect(201);
    const questionId = qRes.body.data.id as string;

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    const startRes = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    const attemptId = startRes.body.data.attempt.id as string;

    // Upload inside normal window -> isLateUpload = false
    const onTime = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_JPG, 'page1.jpg')
      .expect(201);
    expect(onTime.body.data.isLateUpload).toBe(false);

    // Move assessment endAt to 5 minutes ago (now inside 15-min grace period; grace ends in +10m)
    const pastEnd = new Date(Date.now() - 5 * 60_000);
    const graceEnd = new Date(pastEnd.getTime() + 15 * 60_000);
    await h.prisma.assessment.update({
      where: { id: assessmentId },
      data: { endAt: pastEnd },
    });
    await h.prisma.assessmentAttempt.update({
      where: { id: attemptId },
      data: { deadlineAt: graceEnd },
    });

    // Upload during grace period -> allowed, isLateUpload = true
    const lateUpload = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_PNG, 'page2.png')
      .expect(201);
    expect(lateUpload.body.data.isLateUpload).toBe(true);

    // Move grace deadline to 1 minute ago -> upload refused & attempt closes automatically
    const expiredGrace = new Date(Date.now() - 60_000);
    await h.prisma.assessmentAttempt.update({
      where: { id: attemptId },
      data: { deadlineAt: expiredGrace },
    });

    const afterGrace = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_PNG, 'page3.png')
      .expect(400);
    expect(afterGrace.body.code).toBe('ATTEMPT_DEADLINE_PASSED');

    // Sweep is idempotent after auto-close
    const sweepAgain = await sweepExpiredAttempts(h.prisma, new Date(), assessmentId);
    expect(sweepAgain.sweptCount).toBe(0);

    const dbAttempt = await h.prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(dbAttempt.status).toBe('AUTO_SUBMITTED');
  });

  it('3. File validation & limits: fake .exe renamed .jpg rejected, >5MB rejected, >4 photos/question rejected, delete & replace works', async () => {
    const w = await setupWorld();
    const created = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        type: 'SUBJECTIVE',
        title: 'File Limits Test',
        batchId: w.boardsBatchId,
        courseId: w.courseId,
        startAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        durationMinutes: 60,
      })
      .expect(201);
    const assessmentId = created.body.data.id as string;

    const qRes = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ prompt: 'Draw crystal field splitting diagram.', maxMarks: 5 })
      .expect(201);
    const questionId = qRes.body.data.id as string;

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    const startRes = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    const attemptId = startRes.body.data.attempt.id as string;

    // Fake .exe renamed to .jpg rejected by magic-byte check
    const fakeRes = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', FAKE_EXE_AS_JPG, 'malware.jpg')
      .expect(400);
    expect(fakeRes.body.code).toBe('INVALID_FILE_TYPE');

    // Image > 5 MB rejected
    const oversized = Buffer.concat([VALID_PNG, Buffer.alloc(5 * 1024 * 1024 + 64, 0x00)]);
    const bigRes = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', oversized, 'huge.png')
      .expect(413);
    expect(bigRes.body.code).toBe('FILE_TOO_LARGE');

    // Upload 4 valid photos -> all succeed
    const photoIds: string[] = [];
    for (let i = 1; i <= 4; i++) {
      const up = await request(h.app)
        .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
        .set('Authorization', `Bearer ${w.student1Token}`)
        .attach('file', VALID_PNG, `p${i}.png`)
        .expect(201);
      photoIds.push(up.body.data.id as string);
    }

    // 5th photo rejected with PHOTO_LIMIT_EXCEEDED
    const fifth = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_JPG, 'p5.jpg')
      .expect(400);
    expect(fifth.body.code).toBe('PHOTO_LIMIT_EXCEEDED');

    // Delete 1 photo -> can now upload replacement
    await request(h.app)
      .delete(`/api/v1/student/attempts/${attemptId}/photos/${photoIds[0]}`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);

    await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_JPG, 'replacement.jpg')
      .expect(201);
  });

  it('4. Isolation & re-attempt: other student denied photo signed link (403), unassigned teacher denied (403), second attempt refused & re-attempt needs reason', async () => {
    const w = await setupWorld();
    const created = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        type: 'SUBJECTIVE',
        title: 'Isolation & Reattempt Test',
        batchId: w.boardsBatchId,
        courseId: w.courseId,
        startAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        durationMinutes: 60,
      })
      .expect(201);
    const assessmentId = created.body.data.id as string;

    // Unassigned teacher cannot add questions
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.otherTeacherToken}`)
      .send({ prompt: 'Unauthorized Q', maxMarks: 5 })
      .expect(403);

    const qRes = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ prompt: 'Explain Raoult law.', maxMarks: 5 })
      .expect(201);
    const questionId = qRes.body.data.id as string;

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    const s1Start = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    const attempt1Id = s1Start.body.data.attempt.id as string;

    const uploaded = await request(h.app)
      .post(`/api/v1/student/attempts/${attempt1Id}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_PNG, 's1.png')
      .expect(201);
    const photoId = uploaded.body.data.id as string;

    // Student 1 can access own photo signed link
    const ownAccess = await request(h.app)
      .get(`/api/v1/answer-photos/${photoId}/access`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    expect(ownAccess.body.data.expiresInSeconds).toBe(300);

    // Student 2 denied signed link to Student 1's photo (403)
    await request(h.app)
      .get(`/api/v1/answer-photos/${photoId}/access`)
      .set('Authorization', `Bearer ${w.student2Token}`)
      .expect(403);

    // Unassigned teacher denied signed link and grading sheet (403)
    await request(h.app)
      .get(`/api/v1/answer-photos/${photoId}/access`)
      .set('Authorization', `Bearer ${w.otherTeacherToken}`)
      .expect(403);
    await request(h.app)
      .get(`/api/v1/teacher/assessments/${assessmentId}/grading/${attempt1Id}`)
      .set('Authorization', `Bearer ${w.otherTeacherToken}`)
      .expect(403);

    // Submit attempt 1 -> second attempt refused (409)
    await request(h.app)
      .post(`/api/v1/student/attempts/${attempt1Id}/submit`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);

    const dup = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(409);
    expect(dup.body.code).toBe('ATTEMPT_ALREADY_EXISTS');

    // Re-attempt grant without reason rejected (400)
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/reattempt-grants`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ studentUserId: w.student1Id, reason: '' })
      .expect(400);

    // Grant re-attempt with reason -> second attempt allowed, old attempt preserved
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/reattempt-grants`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ studentUserId: w.student1Id, reason: 'Camera failed during upload', windowHours: 24 })
      .expect(201);

    const s1Second = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    expect(s1Second.body.data.attempt.attemptNumber).toBe(2);

    const totalAttempts = await h.prisma.assessmentAttempt.count({
      where: { assessmentId, studentUserId: w.student1Id },
    });
    expect(totalAttempts).toBe(2);
  });

  it('5. Grading rules: cannot publish while ungraded, marks cannot exceed maxMarks, 0-photo student is NOT_ATTEMPTED, student sees only own marks', async () => {
    const w = await setupWorld();
    const created = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        type: 'SUBJECTIVE',
        title: 'Organic Mechanisms Subjective',
        batchId: w.boardsBatchId,
        courseId: w.courseId,
        startAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        durationMinutes: 60,
      })
      .expect(201);
    const assessmentId = created.body.data.id as string;

    const q1 = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ prompt: 'SN1 mechanism', maxMarks: 5, modelAnswer: 'Carbocation intermediate' })
      .expect(201);
    const q2 = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ prompt: 'Aldol condensation', maxMarks: 3 })
      .expect(201);

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    // Student 1 uploads photo and submits
    const s1Start = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    const s1AttemptId = s1Start.body.data.attempt.id as string;
    await request(h.app)
      .post(`/api/v1/student/attempts/${s1AttemptId}/questions/${q1.body.data.id}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_PNG, 'q1.png')
      .expect(201);
    await request(h.app)
      .post(`/api/v1/student/attempts/${s1AttemptId}/submit`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);

    // Student 2 starts and submits with 0 photos -> NOT_ATTEMPTED (0 marks, no grading needed)
    const s2Start = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student2Token}`)
      .expect(200);
    const s2AttemptId = s2Start.body.data.attempt.id as string;
    await request(h.app)
      .post(`/api/v1/student/attempts/${s2AttemptId}/submit`)
      .set('Authorization', `Bearer ${w.student2Token}`)
      .expect(200);

    // Cannot publish while Student 1 is ungraded
    const pubBlocked = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish-results`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(400);
    expect(pubBlocked.body.code).toBe('UNGRADED_ATTEMPTS_EXIST');

    // Marks exceeding maxMarks rejected
    await request(h.app)
      .put(`/api/v1/teacher/assessments/${assessmentId}/grading/${s1AttemptId}/questions/${q1.body.data.id}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ marksAwarded: 6, comment: 'Too high' })
      .expect(400);

    // Grade Q1 only -> still not fully graded, publish still blocked
    await request(h.app)
      .put(`/api/v1/teacher/assessments/${assessmentId}/grading/${s1AttemptId}/questions/${q1.body.data.id}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ marksAwarded: 4, comment: 'Good steps' })
      .expect(200);
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish-results`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(400);

    // Grade Q2 -> Student 1 is now fully graded; Student 2 had 0 photos (NOT_ATTEMPTED) so publish succeeds
    await request(h.app)
      .put(`/api/v1/teacher/assessments/${assessmentId}/grading/${s1AttemptId}/questions/${q2.body.data.id}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ marksAwarded: 3, comment: 'Complete reaction' })
      .expect(200);

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish-results`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    // Staff results show Student 2 as NOT_ATTEMPTED with 0 marks, Student 1 with 7/8
    const staffResults = await request(h.app)
      .get(`/api/v1/teacher/assessments/${assessmentId}/results`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);
    const s1Row = staffResults.body.data.rows.find((r: { studentUserId: string }) => r.studentUserId === w.student1Id);
    const s2Row = staffResults.body.data.rows.find((r: { studentUserId: string }) => r.studentUserId === w.student2Id);
    expect(s1Row.totalMarks).toBe(7);
    expect(s1Row.maxMarks).toBe(8);
    expect(s2Row.status).toBe('NOT_ATTEMPTED');
    expect(s2Row.totalMarks).toBe(0);

    // Student 1 sees only own marks (7/8), Student 2 cannot fetch Student 1's attempt
    const s1View = await request(h.app)
      .get(`/api/v1/student/attempts/${s1AttemptId}`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    expect(s1View.body.data.result.totalMarks).toBe(7);
    expect(s1View.body.data.result.questionGrades).toHaveLength(2);
    expect(JSON.stringify(s1View.body)).not.toContain('Student Two');

    await request(h.app)
      .get(`/api/v1/student/attempts/${s1AttemptId}`)
      .set('Authorization', `Bearer ${w.student2Token}`)
      .expect(403);
  });

  it('6. 60-day / 120-day cleanup deletes photos 60 days after results publish (or 120 days after test end if unpublished), keeps marks/comments, is idempotent, and retries failed deletions', async () => {
    const w = await setupWorld();
    const created = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        type: 'SUBJECTIVE',
        title: 'Cleanup Retention Test',
        batchId: w.boardsBatchId,
        courseId: w.courseId,
        startAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        durationMinutes: 60,
      })
      .expect(201);
    const assessmentId = created.body.data.id as string;

    const qRes = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ prompt: 'State Faraday laws.', maxMarks: 5 })
      .expect(201);
    const questionId = qRes.body.data.id as string;

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    const startRes = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    const attemptId = startRes.body.data.attempt.id as string;

    const up = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/questions/${questionId}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_PNG, 'faraday.png')
      .expect(201);
    const photoId = up.body.data.id as string;

    await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);

    await request(h.app)
      .put(`/api/v1/teacher/assessments/${assessmentId}/grading/${attemptId}/questions/${questionId}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ marksAwarded: 5, comment: 'Full marks!' })
      .expect(200);

    await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish-results`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);

    const dbPhoto = await h.prisma.subjectiveAnswerPhoto.findUniqueOrThrow({ where: { id: photoId } });
    expect(memStorage.objects.has(dbPhoto.storagePath)).toBe(true);

    // At 59 days after resultsPublishedAt -> MUST NOT delete
    const at59Days = new Date(Date.now() + 59 * 24 * 60 * 60 * 1000);
    const res59 = await cleanupExpiredAnswerPhotos(h.prisma, memStorage, at59Days, 60);
    expect(res59.deletedCount).toBe(0);
    expect(memStorage.objects.has(dbPhoto.storagePath)).toBe(true);

    // At 61 days with simulated storage deletion failure -> records failure & keeps deletedAt null
    const at61Days = new Date(Date.now() + 61 * 24 * 60 * 60 * 1000);
    memStorage.failDeletePaths.add(dbPhoto.storagePath);
    const resFail = await cleanupExpiredAnswerPhotos(h.prisma, memStorage, at61Days, 60);
    expect(resFail.failedCount).toBe(1);
    expect(resFail.deletedCount).toBe(0);

    const afterFail = await h.prisma.subjectiveAnswerPhoto.findUniqueOrThrow({ where: { id: photoId } });
    expect(afterFail.deletedAt).toBeNull();
    expect(afterFail.deleteFailedCount).toBe(1);

    // Retry when storage recovers -> deletes photo & marks deletedAt
    memStorage.failDeletePaths.delete(dbPhoto.storagePath);
    const resRetry = await cleanupExpiredAnswerPhotos(h.prisma, memStorage, at61Days, 60);
    expect(resRetry.deletedCount).toBe(1);
    expect(resRetry.failedCount).toBe(0);
    expect(memStorage.objects.has(dbPhoto.storagePath)).toBe(false);

    const afterDelete = await h.prisma.subjectiveAnswerPhoto.findUniqueOrThrow({ where: { id: photoId } });
    expect(afterDelete.deletedAt).not.toBeNull();

    // Idempotent on second run
    const resSecond = await cleanupExpiredAnswerPhotos(h.prisma, memStorage, at61Days, 60);
    expect(resSecond.eligibleCount).toBe(0);
    expect(resSecond.deletedCount).toBe(0);

    // Marks & comments remain intact after photo cleanup
    const sAfterCleanup = await request(h.app)
      .get(`/api/v1/student/attempts/${attemptId}`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    expect(sAfterCleanup.body.data.result.totalMarks).toBe(5);
    expect(sAfterCleanup.body.data.result.questionGrades[0].comment).toBe('Full marks!');

    // Unpublished-results fallback: deleted 120 days after test endAt if results are never published
    const unpubTest = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        type: 'SUBJECTIVE',
        title: 'Unpublished Results 120d Fallback Test',
        batchId: w.boardsBatchId,
        courseId: w.courseId,
        startAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        durationMinutes: 60,
      })
      .expect(201);
    const unpubId = unpubTest.body.data.id as string;
    const uq = await request(h.app)
      .post(`/api/v1/teacher/assessments/${unpubId}/subjective-questions`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ prompt: 'Unpublished Q', maxMarks: 5 })
      .expect(201);
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${unpubId}/publish`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .expect(200);
    const uStart = await request(h.app)
      .post(`/api/v1/student/assessments/${unpubId}/start`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .expect(200);
    const uUp = await request(h.app)
      .post(`/api/v1/student/attempts/${uStart.body.data.attempt.id}/questions/${uq.body.data.id}/photos`)
      .set('Authorization', `Bearer ${w.student1Token}`)
      .attach('file', VALID_PNG, 'unpub.png')
      .expect(201);
    const unpubPhoto = await h.prisma.subjectiveAnswerPhoto.findUniqueOrThrow({
      where: { id: uUp.body.data.id },
    });

    // At 119 days after endAt (unpublished) -> NOT deleted
    const at119Days = new Date(Date.now() + 119 * 24 * 60 * 60 * 1000);
    const res119 = await cleanupExpiredAnswerPhotos(h.prisma, memStorage, at119Days, 60, 120);
    expect(res119.deletedCount).toBe(0);
    expect(memStorage.objects.has(unpubPhoto.storagePath)).toBe(true);

    // At 121 days after endAt (unpublished) -> deleted
    const at121Days = new Date(Date.now() + 121 * 24 * 60 * 60 * 1000);
    const res121 = await cleanupExpiredAnswerPhotos(h.prisma, memStorage, at121Days, 60, 120);
    expect(res121.deletedCount).toBe(1);
    expect(memStorage.objects.has(unpubPhoto.storagePath)).toBe(false);
  });

  it('7. Live Supabase Storage check: private answer-sheets/ upload, 5-min signed download, other student denied 403, and cleanup delete', async () => {
    const dotEnv = readRootDotEnv();
    const url = process.env.SUPABASE_URL || dotEnv.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || dotEnv.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_BUCKET_MATERIALS || dotEnv.SUPABASE_BUCKET_MATERIALS || 'materials';

    expect(url).toBeTruthy();
    expect(key).toBeTruthy();

    const realStorage = new SupabaseStorageClient({
      url: url!,
      serviceRoleKey: key!,
      bucket,
    });
    const liveHarness = await createTestHarness({}, realStorage);

    try {
      await liveHarness.resetState();
      await seedUser(liveHarness.prisma, {
        loginId: 'CP-ADM-LIVE',
        name: 'Admin Live',
        role: 'ADMIN',
        password: 'Password123!',
      });
      const adminToken = (
        await request(liveHarness.app)
          .post('/api/v1/auth/login')
          .send({ loginId: 'CP-ADM-LIVE', password: 'Password123!' })
          .expect(200)
      ).body.data.accessToken as string;

      const subj = await request(liveHarness.app)
        .post('/api/v1/admin/subjects')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Chemistry' })
        .expect(201);
      const course = await request(liveHarness.app)
        .post('/api/v1/admin/courses')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Live Boards Chem', subjectId: subj.body.data.id })
        .expect(201);
      const batch = await request(liveHarness.app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Live Boards',
          code: 'LIVE-BRD',
          examTrack: 'BOARDS',
          courseIds: [course.body.data.id],
          teacherIds: [],
        })
        .expect(201);

      await request(liveHarness.app)
        .post('/api/v1/admin/students')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          loginId: 'LIVE-S1',
          name: 'Live Student 1',
          initialPassword: 'Password123!',
          batchIds: [batch.body.data.id],
        })
        .expect(201);
      await request(liveHarness.app)
        .post('/api/v1/admin/students')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          loginId: 'LIVE-S2',
          name: 'Live Student 2',
          initialPassword: 'Password123!',
          batchIds: [batch.body.data.id],
        })
        .expect(201);

      await liveHarness.prisma.user.updateMany({ data: { mustChangePassword: false } });

      const s1Token = (
        await request(liveHarness.app)
          .post('/api/v1/auth/login')
          .send({ loginId: 'LIVE-S1', password: 'Password123!' })
          .expect(200)
      ).body.data.accessToken as string;
      const s2Token = (
        await request(liveHarness.app)
          .post('/api/v1/auth/login')
          .send({ loginId: 'LIVE-S2', password: 'Password123!' })
          .expect(200)
      ).body.data.accessToken as string;

      const assess = await request(liveHarness.app)
        .post('/api/v1/admin/assessments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'SUBJECTIVE',
          title: 'Live Supabase Answer Sheet Check',
          batchId: batch.body.data.id,
          courseId: course.body.data.id,
          startAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          durationMinutes: 60,
        })
        .expect(201);
      const assessmentId = assess.body.data.id as string;

      const q = await request(liveHarness.app)
        .post(`/api/v1/admin/assessments/${assessmentId}/subjective-questions`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ prompt: 'Live Q1', maxMarks: 5 })
        .expect(201);

      await request(liveHarness.app)
        .post(`/api/v1/admin/assessments/${assessmentId}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const started = await request(liveHarness.app)
        .post(`/api/v1/student/assessments/${assessmentId}/start`)
        .set('Authorization', `Bearer ${s1Token}`)
        .expect(200);
      const attemptId = started.body.data.attempt.id as string;

      // 1. Upload real PNG to Supabase Storage under answer-sheets/
      const up = await request(liveHarness.app)
        .post(`/api/v1/student/attempts/${attemptId}/questions/${q.body.data.id}/photos`)
        .set('Authorization', `Bearer ${s1Token}`)
        .attach('file', VALID_PNG, 'live-answer.png')
        .expect(201);
      const photoId = up.body.data.id as string;

      const dbPhoto = await liveHarness.prisma.subjectiveAnswerPhoto.findUniqueOrThrow({
        where: { id: photoId },
      });
      expect(dbPhoto.storagePath.startsWith('answer-sheets/')).toBe(true);

      // 2. Signed download works for owner (HTTP 200 with exact PNG bytes)
      const accessRes = await request(liveHarness.app)
        .get(`/api/v1/answer-photos/${photoId}/access`)
        .set('Authorization', `Bearer ${s1Token}`)
        .expect(200);
      const fetched = await fetch(accessRes.body.data.url as string);
      expect(fetched.status).toBe(200);
      const bytes = Buffer.from(await fetched.arrayBuffer());
      expect(bytes.equals(VALID_PNG)).toBe(true);

      // 3. Another student denied 403
      await request(liveHarness.app)
        .get(`/api/v1/answer-photos/${photoId}/access`)
        .set('Authorization', `Bearer ${s2Token}`)
        .expect(403);

      // 4. Submit, grade, publish, then run 60-day cleanup -> deletes real object from Supabase
      await request(liveHarness.app)
        .post(`/api/v1/student/attempts/${attemptId}/submit`)
        .set('Authorization', `Bearer ${s1Token}`)
        .expect(200);
      await request(liveHarness.app)
        .put(`/api/v1/admin/assessments/${assessmentId}/grading/${attemptId}/questions/${q.body.data.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ marksAwarded: 5 })
        .expect(200);
      await request(liveHarness.app)
        .post(`/api/v1/admin/assessments/${assessmentId}/publish-results`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const future61d = new Date(Date.now() + 61 * 24 * 60 * 60 * 1000);
      const cleaned = await cleanupExpiredAnswerPhotos(liveHarness.prisma, realStorage, future61d, 60);
      expect(cleaned.deletedCount).toBe(1);

      // Verify object is really gone from Supabase & API returns 404
      await request(liveHarness.app)
        .get(`/api/v1/answer-photos/${photoId}/access`)
        .set('Authorization', `Bearer ${s1Token}`)
        .expect(404);
      await expect(realStorage.createSignedDownloadUrl(dbPhoto.storagePath, 60)).rejects.toThrow();
    } finally {
      await liveHarness.cleanup();
    }
  }, 30_000);
});
