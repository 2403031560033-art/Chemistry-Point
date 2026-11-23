import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SIGNED_URL_EXPIRES_IN_SECONDS } from '../src/lib/file-validation.js';
import type { StorageProvider } from '../src/lib/supabase-storage.js';
import { sweepExpiredAttempts } from '../src/modules/assessments/assessments.grading.js';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

class MemoryStorage implements StorageProvider {
  public readonly bucket = 'test-assessments-bucket';
  public readonly objects = new Map<string, { body: Buffer; mimeType: string }>();

  async uploadObject(path: string, body: Buffer, mimeType: string): Promise<void> {
    this.objects.set(path, { body: Buffer.from(body), mimeType });
  }
  async deleteObject(path: string): Promise<void> {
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

function assertNoAnswerLeak(body: unknown) {
  const serialized = JSON.stringify(body);
  expect(serialized).not.toContain('correctOptionIndex');
  expect(serialized).not.toContain('isCorrect');
}

describe('Phase 5B — MCQ Tests, Quizzes, Grading, Re-attempts & Results (D-28a to D-28c)', () => {
  let h: TestHarness;
  let storage: MemoryStorage;

  beforeAll(async () => {
    storage = new MemoryStorage();
    h = await createTestHarness({}, storage);
  });

  beforeEach(async () => {
    storage.objects.clear();
    await h.resetState();
  });

  afterAll(async () => {
    await h.cleanup();
  });

  async function loginAs(loginId: string, password = 'Strong#Pass1'): Promise<string> {
    const res = await request(h.app).post('/api/v1/auth/login').send({ loginId, password });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  async function seedFixture() {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-5B', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-5B');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const courseJee = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'JEE Physical Chemistry', subjectId });
    const courseBoards = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Class 12 Boards Chemistry', subjectId });

    const teacherA = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ loginId: 'TCH-5BA', name: 'Teacher A', initialPassword: 'Strong#Pass1', subjectId });
    const teacherB = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ loginId: 'TCH-5BB', name: 'Teacher B', initialPassword: 'Strong#Pass1', subjectId });

    // JEE Batch (Teacher A) & BOARDS Batch (Teacher B)
    const jeeBatch = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'JEE Target Batch',
        code: '5B-JEE',
        examTrack: 'JEE',
        courseIds: [courseJee.body.data.id],
        teacherIds: [teacherA.body.data.id],
      });
    const boardsBatch = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Boards Class 12 Batch',
        code: '5B-BRD',
        examTrack: 'BOARDS',
        courseIds: [courseBoards.body.data.id],
        teacherIds: [teacherB.body.data.id],
      });

    const stuJee1 = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-J1',
        name: 'Aarav JEE',
        initialPassword: 'Strong#Pass1',
        batchIds: [jeeBatch.body.data.id],
      });
    const stuJee2 = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-J2',
        name: '=HYPERLINK("http://evil.test","Diya")',
        initialPassword: 'Strong#Pass1',
        batchIds: [jeeBatch.body.data.id],
      });
    const stuBoards = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-B1',
        name: 'Rohan Boards',
        initialPassword: 'Strong#Pass1',
        batchIds: [boardsBatch.body.data.id],
      });

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    return {
      admToken,
      tchAToken: await loginAs('TCH-5BA'),
      tchBToken: await loginAs('TCH-5BB'),
      stuJee1Token: await loginAs('STU-J1'),
      stuJee2Token: await loginAs('STU-J2'),
      stuBoardsToken: await loginAs('STU-B1'),
      courseJeeId: courseJee.body.data.id as string,
      courseBoardsId: courseBoards.body.data.id as string,
      jeeBatchId: jeeBatch.body.data.id as string,
      boardsBatchId: boardsBatch.body.data.id as string,
      stuJee1Id: stuJee1.body.data.id as string,
      stuJee2Id: stuJee2.body.data.id as string,
      stuBoardsId: stuBoards.body.data.id as string,
    };
  }

  it('1. BOARDS examTrack enforcement (D-28b): negative marking rejected on BOARDS (TEST & QUIZ); QUIZ rejected on BOARDS; both allowed on JEE', async () => {
    const fx = await seedFixture();
    const startAt = new Date(Date.now() + 3_600_000).toISOString();

    // Negative marking on BOARDS TEST -> 400 NEGATIVE_MARKING_NOT_ALLOWED
    const negBoardsTest = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({
        type: 'TEST',
        title: 'Boards Test With Neg',
        batchId: fx.boardsBatchId,
        courseId: fx.courseBoardsId,
        startAt,
        durationMinutes: 60,
        negativeMarkingEnabled: true,
        marksPerCorrect: 4,
        negativeMarksPerWrong: 1,
      });
    expect(negBoardsTest.status).toBe(400);
    expect(negBoardsTest.body.code).toBe('NEGATIVE_MARKING_NOT_ALLOWED');

    // QUIZ on BOARDS (without negative marking) -> 400 QUIZ_NOT_ALLOWED_FOR_BOARDS
    const quizBoards = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({
        type: 'QUIZ',
        title: 'Boards Quiz Forbidden',
        topic: 'Electrochemistry',
        batchId: fx.boardsBatchId,
        courseId: fx.courseBoardsId,
      });
    expect(quizBoards.status).toBe(400);
    expect(quizBoards.body.code).toBe('QUIZ_NOT_ALLOWED_FOR_BOARDS');

    // QUIZ on BOARDS WITH negative marking -> also rejected (400)
    const negQuizBoards = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({
        type: 'QUIZ',
        title: 'Boards Neg Quiz Forbidden',
        topic: 'Electrochemistry',
        batchId: fx.boardsBatchId,
        courseId: fx.courseBoardsId,
        negativeMarkingEnabled: true,
        marksPerCorrect: 4,
        negativeMarksPerWrong: 1,
      });
    expect(negQuizBoards.status).toBe(400);

    // QUIZ with negative marking on JEE -> 201
    const quizJee = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        type: 'QUIZ',
        title: 'JEE Practice Quiz',
        topic: 'Mole Concept',
        batchId: fx.jeeBatchId,
        courseId: fx.courseJeeId,
        negativeMarkingEnabled: true,
        marksPerCorrect: 4,
        negativeMarksPerWrong: 1,
      });
    expect(quizJee.status).toBe(201);
  });

  it('2. Draft invisibility, permissions, question lock after first attempt & question diagram image upload', async () => {
    const fx = await seedFixture();
    const startAt = new Date(Date.now() - 60_000).toISOString(); // already open

    // Teacher B (unassigned to JEE batch) denied creating assessment for JEE batch (403)
    const tchBCreate = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({
        type: 'TEST',
        title: 'Unauthorized Batch Test',
        batchId: fx.jeeBatchId,
        courseId: fx.courseJeeId,
        startAt,
        durationMinutes: 30,
      });
    expect(tchBCreate.status).toBe(403);

    // Teacher A creates a DRAFT test & adds 1 question with PNG diagram image
    const created = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        type: 'TEST',
        title: 'Lock & Image Test',
        batchId: fx.jeeBatchId,
        courseId: fx.courseJeeId,
        startAt,
        durationMinutes: 30,
        marksPerCorrect: 4,
      });
    const assessmentId: string = created.body.data.id;

    const qRes = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/questions`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        prompt: 'What is the hybridization of CH4?',
        options: ['sp', 'sp2', 'sp3', 'dsp2'],
        correctOptionIndex: 2,
      });
    expect(qRes.status).toBe(201);
    const qId: string = qRes.body.data.id;

    // Upload valid PNG image under assessments/ prefix; reject fake PDF disguised as PNG
    const fakeImg = Buffer.from('%PDF-1.4\nFake', 'utf8');
    const badImg = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/questions/${qId}/image`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .attach('file', fakeImg, { filename: 'fake.png', contentType: 'image/png' });
    expect(badImg.status).toBe(400);

    const validPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('CH4-DIAGRAM', 'utf8'),
    ]);
    const okImg = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/questions/${qId}/image`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .attach('file', validPng, { filename: 'ch4.png', contentType: 'image/png' });
    expect(okImg.status).toBe(200);
    expect([...storage.objects.keys()][0]).toMatch(/^assessments\//);

    // Draft assessment is INVISIBLE to JEE students
    const stuDraftList = await request(h.app)
      .get('/api/v1/student/assessments')
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(stuDraftList.body.data).toHaveLength(0);

    // Publish assessment
    const pub = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/publish`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(pub.status).toBe(200);

    // Student of another batch (Boards) is DENIED (403)
    const boardsStart = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${fx.stuBoardsToken}`);
    expect(boardsStart.status).toBe(403);

    // JEE student starts attempt -> gets signed imageUrl and NO correctOptionIndex
    const startRes = await request(h.app)
      .post(`/api/v1/student/assessments/${assessmentId}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.questions[0].imageUrl).toContain('assessments/');
    assertNoAnswerLeak(startRes.body);

    // Once first attempt exists, adding/editing/deleting questions or changing marks is LOCKED (400 ASSESSMENT_LOCKED)
    const lockAdd = await request(h.app)
      .post(`/api/v1/teacher/assessments/${assessmentId}/questions`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ prompt: 'Extra Q', options: ['A', 'B'], correctOptionIndex: 0 });
    expect(lockAdd.status).toBe(400);
    expect(lockAdd.body.code).toBe('ASSESSMENT_LOCKED');

    const lockEdit = await request(h.app)
      .patch(`/api/v1/teacher/assessments/${assessmentId}/questions/${qId}`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ prompt: 'Tampered' });
    expect(lockEdit.status).toBe(400);
    expect(lockEdit.body.code).toBe('ASSESSMENT_LOCKED');

    const lockMarks = await request(h.app)
      .patch(`/api/v1/teacher/assessments/${assessmentId}`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ marksPerCorrect: 10 });
    expect(lockMarks.status).toBe(400);
    expect(lockMarks.body.code).toBe('ASSESSMENT_LOCKED');
  });

  it('3. Server-time rules (too early & after deadline), autosave & resume of same attempt, and zero answer-key leak', async () => {
    const fx = await seedFixture();

    // Future test -> starting too early refused (400 ASSESSMENT_NOT_OPEN)
    const futureTest = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        type: 'TEST',
        title: 'Future Test',
        batchId: fx.jeeBatchId,
        courseId: fx.courseJeeId,
        startAt: new Date(Date.now() + 3_600_000).toISOString(),
        durationMinutes: 60,
      });
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${futureTest.body.data.id}/questions`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ prompt: 'Q1', options: ['A', 'B', 'C', 'D'], correctOptionIndex: 0 });
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${futureTest.body.data.id}/publish`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);

    const tooEarly = await request(h.app)
      .post(`/api/v1/student/assessments/${futureTest.body.data.id}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(tooEarly.status).toBe(400);
    expect(tooEarly.body.code).toBe('ASSESSMENT_NOT_OPEN');

    // Open test -> start, autosave, resume returns SAME attempt with saved answers, then expire deadline -> submit refused
    const openTest = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        type: 'TEST',
        title: 'Autosave Resume Test',
        batchId: fx.jeeBatchId,
        courseId: fx.courseJeeId,
        startAt: new Date(Date.now() - 60_000).toISOString(),
        durationMinutes: 30,
      });
    const q1 = await request(h.app)
      .post(`/api/v1/teacher/assessments/${openTest.body.data.id}/questions`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ prompt: 'Atomic number of Carbon?', options: ['4', '6', '8', '12'], correctOptionIndex: 1 });
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${openTest.body.data.id}/publish`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);

    const start1 = await request(h.app)
      .post(`/api/v1/student/assessments/${openTest.body.data.id}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    const attemptId: string = start1.body.data.attempt.id;

    // Autosave answer
    const save1 = await request(h.app)
      .put(`/api/v1/student/attempts/${attemptId}/answers`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`)
      .send({ answers: [{ questionId: q1.body.data.id, selectedOptionIndex: 1 }] });
    expect(save1.status).toBe(200);

    // Resume after disconnect -> SAME attemptId & saved answer intact
    const resumed = await request(h.app)
      .post(`/api/v1/student/assessments/${openTest.body.data.id}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.attempt.id).toBe(attemptId);
    expect(resumed.body.data.attempt.attemptNumber).toBe(1);
    expect(resumed.body.data.savedAnswers[q1.body.data.id]).toBe(1);
    assertNoAnswerLeak(resumed.body);

    // Backdate deadlineAt in DB to simulate deadline passing -> manual submit refused & auto-submitted
    await h.prisma.assessmentAttempt.update({
      where: { id: attemptId },
      data: { deadlineAt: new Date(Date.now() - 5_000) },
    });

    const lateSubmit = await request(h.app)
      .post(`/api/v1/student/attempts/${attemptId}/submit`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(lateSubmit.status).toBe(400);
    expect(lateSubmit.body.code).toBe('ATTEMPT_DEADLINE_PASSED');

    const dbAttempt = await h.prisma.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(dbAttempt.status).toBe('AUTO_SUBMITTED');
    expect(dbAttempt.totalMarks).toBe(4);
  });

  it('4. Grading arithmetic (with & without negative marking), manual result publish, student isolation & CSV formula escaping', async () => {
    const fx = await seedFixture();
    const startAt = new Date(Date.now() - 60_000).toISOString();

    // A) JEE Test WITH negative marking (+4 correct, -1 wrong, 0 unattempted)
    const jeeTest = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        type: 'TEST',
        title: 'JEE Negative Marking Test',
        batchId: fx.jeeBatchId,
        courseId: fx.courseJeeId,
        startAt,
        durationMinutes: 60,
        negativeMarkingEnabled: true,
        marksPerCorrect: 4,
        negativeMarksPerWrong: 1,
      });
    const testId: string = jeeTest.body.data.id;

    const qIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const q = await request(h.app)
        .post(`/api/v1/teacher/assessments/${testId}/questions`)
        .set('Authorization', `Bearer ${fx.tchAToken}`)
        .send({ prompt: `Q${i + 1}`, options: ['A', 'B', 'C', 'D'], correctOptionIndex: 0 });
      qIds.push(q.body.data.id as string);
    }
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${testId}/publish`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);

    // Student JEE 1 attempts: 2 correct (Q1, Q2), 1 wrong (Q3), 1 unattempted (Q4) => 8 - 1 = 7 / 16
    const startJ1 = await request(h.app)
      .post(`/api/v1/student/assessments/${testId}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    const attJ1Id: string = startJ1.body.data.attempt.id;
    await request(h.app)
      .put(`/api/v1/student/attempts/${attJ1Id}/answers`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`)
      .send({
        answers: [
          { questionId: qIds[0]!, selectedOptionIndex: 0 },
          { questionId: qIds[1]!, selectedOptionIndex: 0 },
          { questionId: qIds[2]!, selectedOptionIndex: 2 },
        ],
      });
    const subJ1 = await request(h.app)
      .post(`/api/v1/student/attempts/${attJ1Id}/submit`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(subJ1.status).toBe(200);
    // Before publish-results -> PENDING, result is null, no answer leak
    expect(subJ1.body.data.resultStatus).toBe('PENDING');
    expect(subJ1.body.data.result).toBeNull();
    assertNoAnswerLeak(subJ1.body);

    // Teacher publishes results
    const pubRes = await request(h.app)
      .post(`/api/v1/teacher/assessments/${testId}/publish-results`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(pubRes.status).toBe(200);

    // Student JEE 1 now sees ONLY own marks (7/16, 2 correct, 1 wrong, 1 unattempted, 1 neg deducted)
    const stuListAfter = await request(h.app)
      .get('/api/v1/student/assessments')
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(stuListAfter.body.data[0].resultStatus).toBe('PUBLISHED');
    expect(stuListAfter.body.data[0].myResult).toEqual({
      totalMarks: 7,
      maxMarks: 16,
      correctCount: 2,
      wrongCount: 1,
      unattemptedCount: 1,
      negativeMarksDeducted: 1,
    });
    assertNoAnswerLeak(stuListAfter.body);

    // Teacher results table shows Student JEE 1 (7 marks) + Student JEE 2 (NOT_ATTEMPTED)
    const staffResults = await request(h.app)
      .get(`/api/v1/teacher/assessments/${testId}/results`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(staffResults.status).toBe(200);
    expect(staffResults.body.data.rows).toHaveLength(2);
    expect(staffResults.body.data.rows[0].loginId).toBe('STU-J1');
    expect(staffResults.body.data.rows[0].totalMarks).toBe(7);
    expect(staffResults.body.data.rows[1].loginId).toBe('STU-J2');
    expect(staffResults.body.data.rows[1].status).toBe('NOT_ATTEMPTED');

    // CSV export escapes formula-injection name for STU-J2 and denies Teacher B (403)
    const csvDenied = await request(h.app)
      .get(`/api/v1/teacher/assessments/${testId}/results.csv`)
      .set('Authorization', `Bearer ${fx.tchBToken}`);
    expect(csvDenied.status).toBe(403);

    const csvOk = await request(h.app)
      .get(`/api/v1/teacher/assessments/${testId}/results.csv`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(csvOk.status).toBe(200);
    expect(csvOk.headers['content-type']).toContain('text/csv');
    expect(csvOk.text).toContain("'=HYPERLINK");

    // B) BOARDS Test WITHOUT negative marking (+5 correct, 0 wrong): 1 correct + 1 wrong = 5 / 10
    const brdTest = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({
        type: 'TEST',
        title: 'Boards No Negative Test',
        batchId: fx.boardsBatchId,
        courseId: fx.courseBoardsId,
        startAt,
        durationMinutes: 60,
        negativeMarkingEnabled: false,
        marksPerCorrect: 5,
        negativeMarksPerWrong: 0,
      });
    const bq1 = await request(h.app)
      .post(`/api/v1/teacher/assessments/${brdTest.body.data.id}/questions`)
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({ prompt: 'BQ1', options: ['A', 'B', 'C', 'D'], correctOptionIndex: 1 });
    const bq2 = await request(h.app)
      .post(`/api/v1/teacher/assessments/${brdTest.body.data.id}/questions`)
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({ prompt: 'BQ2', options: ['A', 'B', 'C', 'D'], correctOptionIndex: 2 });
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${brdTest.body.data.id}/publish`)
      .set('Authorization', `Bearer ${fx.tchBToken}`);

    const startB = await request(h.app)
      .post(`/api/v1/student/assessments/${brdTest.body.data.id}/start`)
      .set('Authorization', `Bearer ${fx.stuBoardsToken}`);
    await request(h.app)
      .put(`/api/v1/student/attempts/${startB.body.data.attempt.id}/answers`)
      .set('Authorization', `Bearer ${fx.stuBoardsToken}`)
      .send({
        answers: [
          { questionId: bq1.body.data.id, selectedOptionIndex: 1 }, // correct (+5)
          { questionId: bq2.body.data.id, selectedOptionIndex: 0 }, // wrong (0)
        ],
      });
    await request(h.app)
      .post(`/api/v1/student/attempts/${startB.body.data.attempt.id}/submit`)
      .set('Authorization', `Bearer ${fx.stuBoardsToken}`);
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${brdTest.body.data.id}/publish-results`)
      .set('Authorization', `Bearer ${fx.tchBToken}`);

    const stuBRes = await request(h.app)
      .get('/api/v1/student/assessments')
      .set('Authorization', `Bearer ${fx.stuBoardsToken}`);
    expect(stuBRes.body.data[0].myResult).toEqual({
      totalMarks: 5,
      maxMarks: 10,
      correctCount: 1,
      wrongCount: 1,
      unattemptedCount: 0,
      negativeMarksDeducted: 0,
    });
  });

  it('5. One-attempt rule, re-attempt grant (reason required, keeps old attempt, audited), QUIZ immediate result & idempotent auto-submit sweep', async () => {
    const fx = await seedFixture();

    // JEE QUIZ (immediate result on submit, no answer key)
    const quiz = await request(h.app)
      .post('/api/v1/teacher/assessments')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        type: 'QUIZ',
        title: 'Kinetics Practice Quiz',
        topic: 'Chemical Kinetics',
        batchId: fx.jeeBatchId,
        courseId: fx.courseJeeId,
        durationMinutes: 15,
        marksPerCorrect: 4,
      });
    const quizId: string = quiz.body.data.id;
    const q1 = await request(h.app)
      .post(`/api/v1/teacher/assessments/${quizId}/questions`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ prompt: 'Unit of first-order rate constant?', options: ['s^-1', 'mol/L', 'L/mol/s', 's'], correctOptionIndex: 0 });
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${quizId}/publish`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);

    // Attempt #1
    const start1 = await request(h.app)
      .post(`/api/v1/student/assessments/${quizId}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    const att1Id: string = start1.body.data.attempt.id;
    const sub1 = await request(h.app)
      .post(`/api/v1/student/attempts/${att1Id}/submit`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(sub1.status).toBe(200);
    // Quiz shows own result immediately after submit
    expect(sub1.body.data.resultStatus).toBe('PUBLISHED');
    expect(sub1.body.data.result.totalMarks).toBe(0);
    assertNoAnswerLeak(sub1.body);

    // Second attempt refused (409 ATTEMPT_ALREADY_EXISTS)
    const secondRefused = await request(h.app)
      .post(`/api/v1/student/assessments/${quizId}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(secondRefused.status).toBe(409);
    expect(secondRefused.body.code).toBe('ATTEMPT_ALREADY_EXISTS');

    // Re-attempt grant without reason -> 400
    const grantNoReason = await request(h.app)
      .post(`/api/v1/teacher/assessments/${quizId}/reattempt-grants`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ studentUserId: fx.stuJee1Id, reason: '' });
    expect(grantNoReason.status).toBe(400);

    // Grant re-attempt with reason -> audited, keeps Attempt #1, creates Attempt #2
    const grantOk = await request(h.app)
      .post(`/api/v1/teacher/assessments/${quizId}/reattempt-grants`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ studentUserId: fx.stuJee1Id, reason: 'Network outage during first attempt' });
    expect(grantOk.status).toBe(201);

    const grantAudit = await h.prisma.auditLog.findFirst({
      where: {
        action: 'ASSESSMENT_REATTEMPT_GRANTED',
        reason: 'Network outage during first attempt',
      },
    });
    expect(grantAudit).not.toBeNull();

    const start2 = await request(h.app)
      .post(`/api/v1/student/assessments/${quizId}/start`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`);
    expect(start2.status).toBe(200);
    expect(start2.body.data.attempt.attemptNumber).toBe(2);
    const att2Id: string = start2.body.data.attempt.id;

    await request(h.app)
      .put(`/api/v1/student/attempts/${att2Id}/answers`)
      .set('Authorization', `Bearer ${fx.stuJee1Token}`)
      .send({ answers: [{ questionId: q1.body.data.id, selectedOptionIndex: 0 }] });

    // Simulate Attempt #2 expiring -> run periodic auto-submit sweep TWICE (must be idempotent!)
    await h.prisma.assessmentAttempt.update({
      where: { id: att2Id },
      data: { deadlineAt: new Date(Date.now() - 10_000) },
    });

    const sweep1 = await sweepExpiredAttempts(h.prisma, new Date());
    expect(sweep1.sweptCount).toBe(1);

    const sweep2 = await sweepExpiredAttempts(h.prisma, new Date());
    expect(sweep2.sweptCount).toBe(0);

    // Both Attempt #1 and Attempt #2 exist in DB; Attempt #2 is AUTO_SUBMITTED with 4 marks
    const allAttempts = await h.prisma.assessmentAttempt.findMany({
      where: { assessmentId: quizId, studentUserId: fx.stuJee1Id },
      orderBy: { attemptNumber: 'asc' },
    });
    expect(allAttempts).toHaveLength(2);
    expect(allAttempts[0]!.status).toBe('SUBMITTED');
    expect(allAttempts[1]!.status).toBe('AUTO_SUBMITTED');
    expect(allAttempts[1]!.totalMarks).toBe(4);
  });
});
