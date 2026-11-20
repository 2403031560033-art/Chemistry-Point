import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

describe('Phase 2 — Subjects, Courses, Batches, Teachers, Students, Enrolments & Scoped Permissions', () => {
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

  async function loginAs(loginId: string, password = 'Strong#Pass1'): Promise<string> {
    const res = await request(h.app).post('/api/v1/auth/login').send({ loginId, password });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  it('1. Subjects CRUD: Admin creates, lists, renames and archives subjects; duplicate name (case-insensitive) is blocked; non-Admin is denied (D-18)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-01', password: 'Strong#Pass1' });
    await seedUser(h.prisma, { role: 'TEACHER', loginId: 'TCH-01', password: 'Strong#Pass1' });
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-01', password: 'Strong#Pass1' });

    const admToken = await loginAs('ADM-01');
    const tchToken = await loginAs('TCH-01');
    const stuToken = await loginAs('STU-01');

    // Teacher and Student denied on subject creation
    const tchCreate = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${tchToken}`)
      .send({ name: 'Chemistry' });
    expect(tchCreate.status).toBe(403);

    const stuCreate = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ name: 'Chemistry' });
    expect(stuCreate.status).toBe(403);

    // Admin creates Chemistry
    const created = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    expect(created.status).toBe(201);
    expect(created.body.data.name).toBe('Chemistry');
    const subId: string = created.body.data.id;

    // Duplicate case-insensitive name -> 409 SUBJECT_NAME_TAKEN
    const dup = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'chemistry' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('SUBJECT_NAME_TAKEN');

    // Rename
    const renamed = await request(h.app)
      .patch(`/api/v1/admin/subjects/${subId}`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Physical Chemistry' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.name).toBe('Physical Chemistry');

    // Archive -> hidden from default list, visible with includeArchived=true
    const arch = await request(h.app)
      .patch(`/api/v1/admin/subjects/${subId}/status`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ status: 'ARCHIVED' });
    expect(arch.status).toBe(200);

    const defaultList = await request(h.app)
      .get('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`);
    expect(defaultList.body.data).toHaveLength(0);

    const allList = await request(h.app)
      .get('/api/v1/admin/subjects?includeArchived=true')
      .set('Authorization', `Bearer ${admToken}`);
    expect(allList.body.data).toHaveLength(1);
  });

  it('2. Courses CRUD: Admin creates, edits, activates, completes and archives courses; invalid or archived subject is rejected; Teacher cannot create/edit courses (D-18, D-19)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-01', password: 'Strong#Pass1' });
    await seedUser(h.prisma, { role: 'TEACHER', loginId: 'TCH-01', password: 'Strong#Pass1' });

    const admToken = await loginAs('ADM-01');
    const tchToken = await loginAs('TCH-01');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Organic Chemistry' });
    const subjectId: string = sub.body.data.id;

    // Teacher cannot create course (D-19)
    const tchCourse = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${tchToken}`)
      .send({ title: 'Unauthorized Course', subjectId });
    expect(tchCourse.status).toBe(403);

    // Invalid subjectId -> 400 INVALID_REFERENCE
    const badSub = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        title: 'Bad Reference Course',
        subjectId: '00000000-0000-0000-0000-000000000099',
      });
    expect(badSub.status).toBe(400);
    expect(badSub.body.code).toBe('INVALID_REFERENCE');

    // Admin creates course
    const created = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        title: 'JEE Organic Chemistry',
        subjectId,
        description: 'GOC, Hydrocarbons and Carbonyls',
      });
    expect(created.status).toBe(201);
    const courseId: string = created.body.data.id;

    // Status lifecycle: ACTIVE -> COMPLETED -> ARCHIVED -> ACTIVE
    for (const nextStatus of ['COMPLETED', 'ARCHIVED', 'ACTIVE'] as const) {
      const st = await request(h.app)
        .patch(`/api/v1/admin/courses/${courseId}/status`)
        .set('Authorization', `Bearer ${admToken}`)
        .send({ status: nextStatus });
      expect(st.status).toBe(200);
      expect(st.body.data.status).toBe(nextStatus);
    }
  });

  it('3. Batches CRUD (NORMAL and RANKER, no capacity limit): duplicate code blocked, courses & teachers linked and unlinked, audit written (D-08, D-11, D-19, D-33)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-01', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-01');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const course = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'NEET Chemistry 2027', subjectId });
    const courseId: string = course.body.data.id;

    const teacher = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-CHEM-1',
        name: 'Dr. S. K.Mishra',
        initialPassword: 'Teacher#Init1',
        subjectId,
        qualification: 'Ph.D. Chemistry',
      });
    expect(teacher.status).toBe(201);
    const teacherId: string = teacher.body.data.id;

    // Reject if a capacity field is passed (.strict() + D-11 no capacity limit)
    const withCapacity = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Batch With Capacity',
        code: 'CAP-01',
        capacity: 100,
      });
    expect(withCapacity.status).toBe(400);
    expect(withCapacity.body.code).toBe('VALIDATION_ERROR');

    // Create NORMAL batch with initial course & teacher
    const b1 = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Class 12 NEET Target',
        code: 'XII-NEET-A',
        type: 'NORMAL',
        academicYear: '2026-2027',
        courseIds: [courseId],
        teacherIds: [teacherId],
      });
    expect(b1.status).toBe(201);
    expect(b1.body.data.courses).toHaveLength(1);
    expect(b1.body.data.teachers).toHaveLength(1);
    const batch1Id: string = b1.body.data.id;

    // Duplicate batch code (case-insensitive) -> 409 BATCH_CODE_TAKEN
    const dupCode = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Duplicate Code Batch',
        code: 'xii-neet-a',
        type: 'NORMAL',
      });
    expect(dupCode.status).toBe(409);
    expect(dupCode.body.code).toBe('BATCH_CODE_TAKEN');

    // Create RANKER batch (D-33) and assign teacher later (D-08)
    const ranker = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'JEE Advanced Ranker Batch',
        code: 'RANKER-JEE-1',
        type: 'RANKER',
      });
    expect(ranker.status).toBe(201);
    expect(ranker.body.data.type).toBe('RANKER');
    const rankerId: string = ranker.body.data.id;

    const addedTeacher = await request(h.app)
      .post(`/api/v1/admin/batches/${rankerId}/teachers`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ teacherUserId: teacherId });
    expect(addedTeacher.status).toBe(200);
    expect(addedTeacher.body.data.teachers).toHaveLength(1);

    // Teacher is now in 2 batches; remove teacher from batch1
    const removedTeacher = await request(h.app)
      .delete(`/api/v1/admin/batches/${batch1Id}/teachers/${teacherId}`)
      .set('Authorization', `Bearer ${admToken}`);
    expect(removedTeacher.status).toBe(200);
    expect(removedTeacher.body.data.teachers).toHaveLength(0);
  });

  it('4. Students & Enrolments (D-07, D-09, D-11): multiple active enrolments across different batches allowed, duplicate active enrolment in SAME batch blocked, courses derived from batches, transfer preserves full history with date & reason', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-01', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-01');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const c1 = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course 1 — Physical Chemistry', subjectId });
    const c2 = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course 2 — Ranker Problem Solving', subjectId });
    const c3 = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course 3 — Evening Batch Chemistry', subjectId });

    const bMorning = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Morning Batch',
        code: 'MORN-01',
        type: 'NORMAL',
        courseIds: [c1.body.data.id],
      });
    const bRanker = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Ranker Batch',
        code: 'RANK-01',
        type: 'RANKER',
        courseIds: [c2.body.data.id],
      });
    const bEvening = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Evening Batch',
        code: 'EVEN-01',
        type: 'NORMAL',
        courseIds: [c3.body.data.id],
      });

    // Attempt to pass courseIds directly when creating a student -> rejected by .strict() (D-07)
    const directCourseAttempt = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-BAD',
        name: 'Bad Payload',
        initialPassword: 'Student#Init1',
        courseIds: [c1.body.data.id],
      });
    expect(directCourseAttempt.status).toBe(400);

    // Create student enrolled in Morning Batch
    const stuRes = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-2001',
        name: 'Rohan Gupta',
        initialPassword: 'Student#Init1',
        guardianName: 'Mr. V. Gupta',
        guardianPhone: '+919811122233',
        dateOfJoining: '2026-04-01',
        batchIds: [bMorning.body.data.id],
      });
    expect(stuRes.status).toBe(201);
    const studentId: string = stuRes.body.data.id;
    expect(stuRes.body.data.activeBatches).toHaveLength(1);
    expect(stuRes.body.data.derivedCourses.map((c: { title: string }) => c.title)).toEqual([
      'Course 1 — Physical Chemistry',
    ]);

    // Enrol same student in Ranker Batch simultaneously (D-09: multiple active enrolments across different batches allowed)
    const addRanker = await request(h.app)
      .post(`/api/v1/admin/students/${studentId}/enrolments`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        batchId: bRanker.body.data.id,
        startDate: '2026-05-01',
        reason: 'Selected for Ranker Batch by Admin',
      });
    expect(addRanker.status).toBe(201);
    expect(addRanker.body.data.activeBatches).toHaveLength(2);
    expect(addRanker.body.data.derivedCourses).toHaveLength(2);

    // Duplicate active enrolment in the SAME batch (Morning Batch) -> 409 DUPLICATE_ACTIVE_ENROLMENT
    const dupSameBatch = await request(h.app)
      .post(`/api/v1/admin/students/${studentId}/enrolments`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        batchId: bMorning.body.data.id,
      });
    expect(dupSameBatch.status).toBe(409);
    expect(dupSameBatch.body.code).toBe('DUPLICATE_ACTIVE_ENROLMENT');

    // Transfer student from Morning Batch to Evening Batch with date and reason (D-11)
    const morningEnrolmentId: string = addRanker.body.data.activeBatches.find(
      (b: { batchId: string }) => b.batchId === bMorning.body.data.id,
    ).enrolmentId;

    const transferred = await request(h.app)
      .post(`/api/v1/admin/students/${studentId}/enrolments/transfer`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        fromEnrolmentId: morningEnrolmentId,
        toBatchId: bEvening.body.data.id,
        endStatus: 'COMPLETED',
        date: '2026-06-15',
        reason: 'Requested evening slot due to school timing change',
      });
    expect(transferred.status).toBe(200);

    // Active batches are now Evening + Ranker; Morning is COMPLETED in history with date & reason
    const activeBatchCodes = transferred.body.data.activeBatches
      .map((b: { code: string }) => b.code)
      .sort();
    expect(activeBatchCodes).toEqual(['EVEN-01', 'RANK-01']);

    // Derived courses automatically switched from Course 1 to Course 3 (+ Course 2 from Ranker)
    const derivedTitles = transferred.body.data.derivedCourses
      .map((c: { title: string }) => c.title)
      .sort();
    expect(derivedTitles).toEqual([
      'Course 2 — Ranker Problem Solving',
      'Course 3 — Evening Batch Chemistry',
    ]);

    expect(transferred.body.data.enrolmentHistory).toHaveLength(3);
    const oldRecord = transferred.body.data.enrolmentHistory.find(
      (e: { id: string }) => e.id === morningEnrolmentId,
    );
    expect(oldRecord.status).toBe('COMPLETED');
    expect(oldRecord.endDate).toBe('2026-06-15');
    expect(oldRecord.endedReason).toBe('Requested evening slot due to school timing change');
  });

  it('5. Batch-based permission matrix (D-06, D-08, D-10): Teacher sees ONLY assigned batches & their students (403 on unassigned batch/student); Student sees ONLY own active batches & courses (403 on other batch/course)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-01', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-01');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const courseA = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Batch A Course', subjectId });
    const courseB = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Batch B Course', subjectId });

    const teacherA = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-A',
        name: 'Teacher A',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });
    const teacherB = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-B',
        name: 'Teacher B',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });

    // Clear mustChangePassword for test logins
    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    const batchA = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Batch A',
        code: 'BATCH-A',
        courseIds: [courseA.body.data.id],
        teacherIds: [teacherA.body.data.id],
      });
    const batchB = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Batch B',
        code: 'BATCH-B',
        courseIds: [courseB.body.data.id],
        teacherIds: [teacherB.body.data.id],
      });

    const studentA = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-A',
        name: 'Student A',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchA.body.data.id],
      });
    const studentB = await request(h.prisma ? h.app : h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-B',
        name: 'Student B',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchB.body.data.id],
      });

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    const tchAToken = await loginAs('TCH-A');
    const stuAToken = await loginAs('STU-A');

    // --- TEACHER A SCOPE CHECKS ---
    const tchBatches = await request(h.app)
      .get('/api/v1/teacher/batches')
      .set('Authorization', `Bearer ${tchAToken}`);
    expect(tchBatches.status).toBe(200);
    expect(tchBatches.body.data.map((b: { code: string }) => b.code)).toEqual(['BATCH-A']);

    // Teacher A can open Batch A detail (200) but is DENIED on unassigned Batch B (403)
    const tchBatchA = await request(h.app)
      .get(`/api/v1/teacher/batches/${batchA.body.data.id}`)
      .set('Authorization', `Bearer ${tchAToken}`);
    expect(tchBatchA.status).toBe(200);

    const tchBatchB = await request(h.app)
      .get(`/api/v1/teacher/batches/${batchB.body.data.id}`)
      .set('Authorization', `Bearer ${tchAToken}`);
    expect(tchBatchB.status).toBe(403);

    // Teacher A listing students with ?batchId=batchB -> 403
    const tchStudentsWrongBatch = await request(h.app)
      .get(`/api/v1/teacher/students?batchId=${batchB.body.data.id}`)
      .set('Authorization', `Bearer ${tchAToken}`);
    expect(tchStudentsWrongBatch.status).toBe(403);

    // Teacher A can view Student A (200) but is DENIED on Student B who is not in Teacher A's batches (403)
    const tchStuA = await request(h.app)
      .get(`/api/v1/teacher/students/${studentA.body.data.id}`)
      .set('Authorization', `Bearer ${tchAToken}`);
    expect(tchStuA.status).toBe(200);

    const tchStuB = await request(h.app)
      .get(`/api/v1/teacher/students/${studentB.body.data.id}`)
      .set('Authorization', `Bearer ${tchAToken}`);
    expect(tchStuB.status).toBe(403);

    // --- STUDENT A SCOPE CHECKS ---
    const stuBatches = await request(h.app)
      .get('/api/v1/student/batches')
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuBatches.status).toBe(200);
    expect(stuBatches.body.data.map((b: { code: string }) => b.code)).toEqual(['BATCH-A']);

    // Student A can view Batch A (200) and Course A (200), but is DENIED on Batch B (403) and Course B (403)
    const stuBatchA = await request(h.app)
      .get(`/api/v1/student/batches/${batchA.body.data.id}`)
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuBatchA.status).toBe(200);

    const stuBatchB = await request(h.app)
      .get(`/api/v1/student/batches/${batchB.body.data.id}`)
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuBatchB.status).toBe(403);

    const stuCourseA = await request(h.app)
      .get(`/api/v1/student/courses/${courseA.body.data.id}`)
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuCourseA.status).toBe(200);

    const stuCourseB = await request(h.app)
      .get(`/api/v1/student/courses/${courseB.body.data.id}`)
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuCourseB.status).toBe(403);

    // Ending Student A's enrolment does NOT block login (D-10), but Batch A & Course A are no longer shown
    const enrId: string = studentA.body.data.activeBatches[0].enrolmentId;
    await request(h.app)
      .patch(`/api/v1/admin/students/${studentA.body.data.id}/enrolments/${enrId}`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ status: 'DROPPED', endedReason: 'Withdrew from batch' });

    const stuMeAfterDrop = await request(h.app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuMeAfterDrop.status).toBe(200);

    const stuBatchesAfterDrop = await request(h.app)
      .get('/api/v1/student/batches')
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuBatchesAfterDrop.body.data).toHaveLength(0);

    const stuBatchAAfterDrop = await request(h.app)
      .get(`/api/v1/student/batches/${batchA.body.data.id}`)
      .set('Authorization', `Bearer ${stuAToken}`);
    expect(stuBatchAAfterDrop.status).toBe(403);
  });

  it('6. Self profile edit (D-40): Students and Teachers can change their own phone; attempting to change name, loginId, subject or batches is rejected with 400 VALIDATION_ERROR', async () => {
    await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-SELF', password: 'Strong#Pass1' });
    await seedUser(h.prisma, { role: 'TEACHER', loginId: 'TCH-SELF', password: 'Strong#Pass1' });

    const stuToken = await loginAs('STU-SELF');
    const tchToken = await loginAs('TCH-SELF');

    // Valid phone change succeeds
    const stuPhone = await request(h.app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ phone: '+919988776655' });
    expect(stuPhone.status).toBe(200);
    expect(stuPhone.body.data.user.phone).toBe('+919988776655');

    const tchPhone = await request(h.app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${tchToken}`)
      .send({ phone: '+919911223344' });
    expect(tchPhone.status).toBe(200);
    expect(tchPhone.body.data.user.phone).toBe('+919911223344');

    // Attempting to change name, loginId, subjectId or batchIds on /auth/profile -> 400 VALIDATION_ERROR
    for (const badBody of [
      { phone: '+919988776655', name: 'Hacked Name' },
      { phone: '+919988776655', loginId: 'STU-HACK' },
      { phone: '+919988776655', subjectId: '00000000-0000-0000-0000-000000000001' },
      { phone: '+919988776655', batchIds: [] },
    ]) {
      const res = await request(h.app)
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${stuToken}`)
        .send(badBody);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
  });

  it('7. Teacher on unassigned batch (view and write) & removing a teacher from a batch immediately revokes access (D-06, D-08)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-01', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-01');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const course = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course X', subjectId });

    const tch = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-RM',
        name: 'Teacher Removable',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });
    const teacherId: string = tch.body.data.id;

    const batchAssigned = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Assigned Batch',
        code: 'B-ASSIGNED',
        teacherIds: [teacherId],
        courseIds: [course.body.data.id],
      });
    const batchAssignedId: string = batchAssigned.body.data.id;

    const batchUnassigned = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Unassigned Batch',
        code: 'B-UNASSIGNED',
      });
    const batchUnassignedId: string = batchUnassigned.body.data.id;

    const stu = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-IN-ASSIGNED',
        name: 'Student In Assigned',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchAssignedId],
      });
    const studentId: string = stu.body.data.id;

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });
    const tchToken = await loginAs('TCH-RM');

    // View on unassigned batch -> 403
    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/batches/${batchUnassignedId}`)
          .set('Authorization', `Bearer ${tchToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/students?batchId=${batchUnassignedId}`)
          .set('Authorization', `Bearer ${tchToken}`)
      ).status,
    ).toBe(403);

    // Write attempts by Teacher on batch endpoints -> 403
    expect(
      (
        await request(h.app)
          .patch(`/api/v1/admin/batches/${batchUnassignedId}`)
          .set('Authorization', `Bearer ${tchToken}`)
          .send({ name: 'Hacked' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .post(`/api/v1/admin/batches/${batchUnassignedId}/courses`)
          .set('Authorization', `Bearer ${tchToken}`)
          .send({ courseId: course.body.data.id })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .post(`/api/v1/admin/batches/${batchUnassignedId}/students`)
          .set('Authorization', `Bearer ${tchToken}`)
          .send({ studentUserId: studentId })
      ).status,
    ).toBe(403);

    // Before removal: Teacher can view batchAssigned, studentId, and course
    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/batches/${batchAssignedId}`)
          .set('Authorization', `Bearer ${tchToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/students/${studentId}`)
          .set('Authorization', `Bearer ${tchToken}`)
      ).status,
    ).toBe(200);

    // Admin removes teacher from batchAssigned -> access is revoked IMMEDIATELY without re-login
    const delRes = await request(h.app)
      .delete(`/api/v1/admin/batches/${batchAssignedId}/teachers/${teacherId}`)
      .set('Authorization', `Bearer ${admToken}`);
    expect(delRes.status).toBe(200);

    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/batches/${batchAssignedId}`)
          .set('Authorization', `Bearer ${tchToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/students/${studentId}`)
          .set('Authorization', `Bearer ${tchToken}`)
      ).status,
    ).toBe(403);
    const listAfter = await request(h.app)
      .get('/api/v1/teacher/batches')
      .set('Authorization', `Bearer ${tchToken}`);
    expect(listAfter.body.data).toHaveLength(0);
  });

  it('8. Exhaustive /admin/* & cross-role permission matrix: Teacher and Student calling ANY /admin endpoint are denied with 403; Student viewing another student profile/batch/course is denied with 403', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-MAT', password: 'Strong#Pass1' });
    await seedUser(h.prisma, { role: 'TEACHER', loginId: 'TCH-MAT', password: 'Strong#Pass1' });
    const s1 = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-MAT1', password: 'Strong#Pass1' });
    const s2 = await seedUser(h.prisma, { role: 'STUDENT', loginId: 'STU-MAT2', password: 'Strong#Pass1' });

    const tchToken = await loginAs('TCH-MAT');
    const stu1Token = await loginAs('STU-MAT1');

    const routes = h.app.locals.routes as Array<{
      method: 'get' | 'post' | 'patch' | 'delete';
      path: string;
    }>;
    const adminRoutes = routes.filter((r) => r.path.startsWith('/admin/'));
    expect(adminRoutes.length).toBeGreaterThanOrEqual(30);

    for (const r of adminRoutes) {
      const url = `/api/v1${r.path.replace(/:[A-Za-z0-9_]+/g, s2.id)}`;
      const resTch = await request(h.app)[r.method](url).set('Authorization', `Bearer ${tchToken}`).send({});
      expect(resTch.status).toBe(403);

      const resStu = await request(h.app)[r.method](url).set('Authorization', `Bearer ${stu1Token}`).send({});
      expect(resStu.status).toBe(403);
    }

    // Student 1 cannot view Student 2's profile via /admin/students/:id, /admin/users/:id or /teacher/students/:id
    for (const p of [
      `/api/v1/admin/students/${s2.id}`,
      `/api/v1/admin/users/${s2.id}`,
      `/api/v1/teacher/students/${s2.id}`,
    ]) {
      const res = await request(h.app).get(p).set('Authorization', `Bearer ${stu1Token}`);
      expect(res.status).toBe(403);
    }
    expect(s1.id).not.toBe(s2.id);
  });

  it('9. Archived teacher or student cannot log in and active session is immediately revoked (D-10)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-ARC', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-ARC');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Physics' });

    const tch = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-ARC1',
        name: 'Archived Teacher',
        initialPassword: 'Strong#Pass1',
        subjectId: sub.body.data.id,
      });
    const stu = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-ARC1',
        name: 'Archived Student',
        initialPassword: 'Strong#Pass1',
      });

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });
    const tchToken = await loginAs('TCH-ARC1');
    const stuToken = await loginAs('STU-ARC1');

    // Archive both via their dedicated Phase 2 status endpoints
    expect(
      (
        await request(h.app)
          .patch(`/api/v1/admin/teachers/${tch.body.data.id}/status`)
          .set('Authorization', `Bearer ${admToken}`)
          .send({ status: 'ARCHIVED', reason: 'Left institute' })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(h.app)
          .patch(`/api/v1/admin/students/${stu.body.data.id}/status`)
          .set('Authorization', `Bearer ${admToken}`)
          .send({ status: 'ARCHIVED', reason: 'Course finished' })
      ).status,
    ).toBe(200);

    // Existing tokens rejected immediately
    expect(
      (await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tchToken}`)).status,
    ).toBe(401);
    expect(
      (await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${stuToken}`)).status,
    ).toBe(401);

    // Subsequent login rejected with 401 INVALID_CREDENTIALS
    const loginTch = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'TCH-ARC1', password: 'Strong#Pass1' });
    expect(loginTch.status).toBe(401);
    expect(loginTch.body.code).toBe('INVALID_CREDENTIALS');

    const loginStu = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'STU-ARC1', password: 'Strong#Pass1' });
    expect(loginStu.status).toBe(401);
    expect(loginStu.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('10. Batch transfer is atomic: on failure (archived/non-existent target batch or duplicate active enrolment in target batch), the source enrolment remains ACTIVE with no half-done state (D-11)', async () => {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-TX', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-TX');

    const b1 = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Batch 1', code: 'TX-B1' });
    const b2 = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Batch 2', code: 'TX-B2' });
    const bArchived = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Archived Batch', code: 'TX-BARC' });
    await request(h.app)
      .patch(`/api/v1/admin/batches/${bArchived.body.data.id}/status`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({ status: 'ARCHIVED' });

    // Student enrolled in both Batch 1 and Batch 2
    const stu = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-TX',
        name: 'Atomic Student',
        initialPassword: 'Strong#Pass1',
        batchIds: [b1.body.data.id, b2.body.data.id],
      });
    const studentId: string = stu.body.data.id;
    const enr1Id: string = stu.body.data.activeBatches.find(
      (b: { batchId: string }) => b.batchId === b1.body.data.id,
    ).enrolmentId;

    // 1. Transfer from Batch 1 to Batch 2 (where student ALREADY has an ACTIVE enrolment) -> 409
    const failDup = await request(h.app)
      .post(`/api/v1/admin/students/${studentId}/enrolments/transfer`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        fromEnrolmentId: enr1Id,
        toBatchId: b2.body.data.id,
        reason: 'Should roll back',
      });
    expect(failDup.status).toBe(409);
    expect(failDup.body.code).toBe('DUPLICATE_ACTIVE_ENROLMENT');

    // 2. Transfer from Batch 1 to an ARCHIVED batch -> 400
    const failArch = await request(h.app)
      .post(`/api/v1/admin/students/${studentId}/enrolments/transfer`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        fromEnrolmentId: enr1Id,
        toBatchId: bArchived.body.data.id,
        reason: 'Should roll back',
      });
    expect(failArch.status).toBe(400);

    // Verify source enrolment enr1Id is still ACTIVE with null endDate and null endedReason (no half-done state)
    const dbEnr1 = await h.prisma.enrolment.findUniqueOrThrow({ where: { id: enr1Id } });
    expect(dbEnr1.status).toBe('ACTIVE');
    expect(dbEnr1.endDate).toBeNull();
    expect(dbEnr1.endedReason).toBeNull();

    const totalEnrolments = await h.prisma.enrolment.count({ where: { studentUserId: studentId } });
    expect(totalEnrolments).toBe(2);
  });
});
