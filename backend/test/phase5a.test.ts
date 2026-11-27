import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

describe('Phase 5A — Attendance & Batch Exam Track (D-16b to D-16f)', () => {
  let h: TestHarness;

  beforeAll(async () => {
    h = await createTestHarness();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-24T06:30:00.000Z')); // 2026-11-24 12:00 IST
    await h.resetState();
  });

  afterEach(() => {
    vi.useRealTimers();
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
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-5A', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-5A');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const courseA = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Physical Chemistry', subjectId });
    const courseB = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Organic Chemistry', subjectId });

    const teacherA = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-5AA',
        name: 'Teacher A',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });
    const teacherB = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-5AB',
        name: 'Teacher B',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });

    const batchA = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'JEE Target A',
        code: '5A-JEE',
        examTrack: 'JEE',
        courseIds: [courseA.body.data.id],
        teacherIds: [teacherA.body.data.id],
      });
    const batchB = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Boards Class 12 B',
        code: '5A-BRD',
        courseIds: [courseB.body.data.id],
        teacherIds: [teacherB.body.data.id],
      });

    // Student A1 & A2 enrolled on 2026-11-01 (BEFORE class date 2026-11-20)
    const studentA1 = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-5AA1',
        name: 'Aarav Sharma',
        initialPassword: 'Strong#Pass1',
        dateOfJoining: '2026-11-01',
        batchIds: [batchA.body.data.id],
      });
    const studentA2 = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-5AA2',
        name: 'Diya Verma',
        initialPassword: 'Strong#Pass1',
        dateOfJoining: '2026-11-01',
        batchIds: [batchA.body.data.id],
      });

    // Normalize initial enrolment startDates to 2026-11-01 so they precede class date 2026-11-20
    await h.prisma.enrolment.updateMany({
      where: { batchId: batchA.body.data.id },
      data: { startDate: new Date('2026-11-01T00:00:00.000Z') },
    });

    // Student A3 enrolled AFTER class date (2026-11-25) -> must NOT appear on 2026-11-20 sheet
    const studentA3 = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-5AA3',
        name: 'Late Joinee',
        initialPassword: 'Strong#Pass1',
      });
    await request(h.app)
      .post(`/api/v1/admin/students/${studentA3.body.data.id}/enrolments`)
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        batchId: batchA.body.data.id,
        startDate: '2026-11-25',
      });

    // Student B1 in Batch B
    const studentB1 = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-5AB1',
        name: 'Rohan Batch B',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchB.body.data.id],
      });
    await h.prisma.enrolment.updateMany({
      where: { batchId: batchB.body.data.id },
      data: { startDate: new Date('2026-11-01T00:00:00.000Z') },
    });

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    return {
      admToken,
      tchAToken: await loginAs('TCH-5AA'),
      tchBToken: await loginAs('TCH-5AB'),
      stuA1Token: await loginAs('STU-5AA1'),
      stuA2Token: await loginAs('STU-5AA2'),
      stuB1Token: await loginAs('STU-5AB1'),
      courseAId: courseA.body.data.id as string,
      courseBId: courseB.body.data.id as string,
      batchAId: batchA.body.data.id as string,
      batchBId: batchB.body.data.id as string,
      studentA1Id: studentA1.body.data.id as string,
      studentA2Id: studentA2.body.data.id as string,
      studentA3Id: studentA3.body.data.id as string,
      studentB1Id: studentB1.body.data.id as string,
    };
  }

  it('1. Batch examTrack (D-16b): defaults safely to BOARDS; Admin creates/edits BOARDS/JEE/NEET and filters; Teacher & Student cannot set examTrack (403)', async () => {
    const fx = await seedFixture();

    // Batch B was created without examTrack -> defaults to BOARDS (migration safe default)
    const getB = await request(h.app)
      .get(`/api/v1/admin/batches/${fx.batchBId}`)
      .set('Authorization', `Bearer ${fx.admToken}`);
    expect(getB.status).toBe(200);
    expect(getB.body.data.examTrack).toBe('BOARDS');

    // Batch A was created with examTrack=JEE
    const getA = await request(h.app)
      .get(`/api/v1/admin/batches/${fx.batchAId}`)
      .set('Authorization', `Bearer ${fx.admToken}`);
    expect(getA.body.data.examTrack).toBe('JEE');

    // Admin updates Batch B examTrack to NEET
    const updB = await request(h.app)
      .patch(`/api/v1/admin/batches/${fx.batchBId}`)
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({ examTrack: 'NEET' });
    expect(updB.status).toBe(200);
    expect(updB.body.data.examTrack).toBe('NEET');

    // Filter by examTrack=NEET returns only Batch B
    const filterNeet = await request(h.app)
      .get('/api/v1/admin/batches?examTrack=NEET')
      .set('Authorization', `Bearer ${fx.admToken}`);
    expect(filterNeet.status).toBe(200);
    expect(filterNeet.body.data).toHaveLength(1);
    expect(filterNeet.body.data[0].id).toBe(fx.batchBId);

    // Teacher & Student cannot create or edit batch examTrack (403)
    const tchEdit = await request(h.app)
      .patch(`/api/v1/admin/batches/${fx.batchAId}`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ examTrack: 'NEET' });
    expect(tchEdit.status).toBe(403);

    const stuEdit = await request(h.app)
      .patch(`/api/v1/admin/batches/${fx.batchAId}`)
      .set('Authorization', `Bearer ${fx.stuA1Token}`)
      .send({ examTrack: 'NEET' });
    expect(stuEdit.status).toBe(403);

    // Raw DB row inserted without examTrack uses column default BOARDS
    const rawBatch = await h.prisma.batch.create({
      data: { name: 'Legacy Batch', code: 'LEG-1', codeNormalized: 'leg-1' },
    });
    expect(rawBatch.examTrack).toBe('BOARDS');
  });

  it('2. LIVE class pre-fill suggestion & late-enrolment exclusion (D-16d, D-16e): pre-fills PRESENT for joined and ABSENT for not-joined without saving anything; excludes students enrolled after class date', async () => {
    const fx = await seedFixture();

    // Schedule LIVE class on 2026-11-20, mark LIVE, Student A1 joins, Student A2 does not join
    const liveCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Electrochemistry Live',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-20T10:00',
        scheduledEnd: '2026-11-20T11:30',
        youtubeUrl: 'https://youtu.be/M7lc1UVf-VE',
        isPublished: true,
      });
    const classId: string = liveCls.body.data.id;

    await request(h.app)
      .patch(`/api/v1/teacher/classes/${classId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });

    const joinRes = await request(h.app)
      .post(`/api/v1/student/classes/${classId}/join`)
      .set('Authorization', `Bearer ${fx.stuA1Token}`);
    expect(joinRes.status).toBe(200);

    // GET attendance sheet -> suggestion only; saves NOTHING to DB
    const sheetRes = await request(h.app)
      .get(`/api/v1/teacher/classes/${classId}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(sheetRes.status).toBe(200);
    expect(sheetRes.body.data.isSaved).toBe(false);
    expect(sheetRes.body.data.isPreFillSuggestion).toBe(true);

    const rows: Array<{
      studentUserId: string;
      status: string | null;
      suggestedStatus: string | null;
      joinedAt: string | null;
    }> = sheetRes.body.data.rows;
    // Only Student A1 & A2 listed; Student A3 (enrolled 2026-11-25) excluded!
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.studentUserId === fx.studentA3Id)).toBeUndefined();

    const rowA1 = rows.find((r) => r.studentUserId === fx.studentA1Id)!;
    const rowA2 = rows.find((r) => r.studentUserId === fx.studentA2Id)!;
    expect(rowA1.joinedAt).toBeTruthy();
    expect(rowA1.status).toBeNull();
    expect(rowA1.suggestedStatus).toBe('PRESENT');
    expect(rowA2.joinedAt).toBeNull();
    expect(rowA2.status).toBeNull();
    expect(rowA2.suggestedStatus).toBe('ABSENT');

    // Verify ZERO rows written to AttendanceRecord before teacher saves
    expect(await h.prisma.attendanceRecord.count({ where: { classId } })).toBe(0);

    // Attempting to save attendance for late-enrolled Student A3 is rejected (400)
    const badSave = await request(h.app)
      .put(`/api/v1/teacher/classes/${classId}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [{ studentUserId: fx.studentA3Id, status: 'PRESENT' }],
      });
    expect(badSave.status).toBe(400);

    // Teacher reviews and saves attendance -> 2 records created (unique per student per class)
    const saveRes = await request(h.app)
      .put(`/api/v1/teacher/classes/${classId}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [
          { studentUserId: fx.studentA1Id, status: 'PRESENT' },
          { studentUserId: fx.studentA2Id, status: 'LATE', note: 'Joined late offline' },
        ],
      });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.data.isSaved).toBe(true);
    expect(saveRes.body.data.isPreFillSuggestion).toBe(false);
    expect(await h.prisma.attendanceRecord.count({ where: { classId } })).toBe(2);
  });

  it('3. OFFLINE class has NO pre-fill; corrections require reason, preserve history & audit log (D-16d, D-16e)', async () => {
    const fx = await seedFixture();

    const offCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Offline Lab Practice',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-20T14:00',
        scheduledEnd: '2026-11-20T15:30',
        isPublished: true,
      });
    const classId: string = offCls.body.data.id;

    // OFFLINE GET sheet -> no pre-fill
    const sheet = await request(h.app)
      .get(`/api/v1/teacher/classes/${classId}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(sheet.status).toBe(200);
    expect(sheet.body.data.isPreFillSuggestion).toBe(false);
    for (const row of sheet.body.data.rows) {
      expect(row.suggestedStatus).toBeNull();
      expect(row.status).toBeNull();
    }

    // Initial save
    const saved = await request(h.app)
      .put(`/api/v1/teacher/classes/${classId}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [
          { studentUserId: fx.studentA1Id, status: 'ABSENT' },
          { studentUserId: fx.studentA2Id, status: 'PRESENT' },
        ],
      });
    expect(saved.status).toBe(200);
    const recA1Id: string = saved.body.data.rows.find(
      (r: { studentUserId: string }) => r.studentUserId === fx.studentA1Id,
    ).recordId;

    // Changing saved status via PUT without correctionReason -> 400
    const noReason = await request(h.app)
      .put(`/api/v1/teacher/classes/${classId}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [
          { studentUserId: fx.studentA1Id, status: 'EXCUSED' },
          { studentUserId: fx.studentA2Id, status: 'PRESENT' },
        ],
      });
    expect(noReason.status).toBe(400);

    // Correcting via PATCH with mandatory reason -> updates status, keeps correction history & writes audit log
    const corrected = await request(h.app)
      .patch(`/api/v1/teacher/attendance/${recA1Id}`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        status: 'EXCUSED',
        note: 'Medical certificate submitted',
        reason: 'Parent submitted medical note',
      });
    expect(corrected.status).toBe(200);
    expect(corrected.body.data.status).toBe('EXCUSED');
    expect(corrected.body.data.correction.previousStatus).toBe('ABSENT');
    expect(corrected.body.data.correction.newStatus).toBe('EXCUSED');
    expect(corrected.body.data.correction.reason).toBe('Parent submitted medical note');

    // Verify history returned on sheet & audit row written
    const sheetAfter = await request(h.app)
      .get(`/api/v1/teacher/classes/${classId}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    const rowA1After = sheetAfter.body.data.rows.find(
      (r: { studentUserId: string }) => r.studentUserId === fx.studentA1Id,
    );
    expect(rowA1After.corrections).toHaveLength(1);
    expect(rowA1After.corrections[0].reason).toBe('Parent submitted medical note');

    const audit = await h.prisma.auditLog.findFirst({
      where: {
        action: 'ATTENDANCE_CORRECTED',
        entityId: recA1Id,
        reason: 'Parent submitted medical note',
      },
    });
    expect(audit).not.toBeNull();

    // Fixed-clock check for TEACHER_ATTENDANCE_CORRECTION_WINDOW_DAYS = 7 (from class scheduledStart 2026-11-20T14:00 IST = 2026-11-20T08:30:00.000Z):
    // 1) Exactly Day 7 (2026-11-27T14:00 IST = 2026-11-27T08:30:00.000Z) -> Teacher correction is ALLOWED (200)
    vi.setSystemTime(new Date('2026-11-27T08:30:00.000Z'));
    const tchTokenDay7 = await loginAs('TCH-5AA');
    const teacherDay7Correction = await request(h.app)
      .patch(`/api/v1/teacher/attendance/${recA1Id}`)
      .set('Authorization', `Bearer ${tchTokenDay7}`)
      .send({
        status: 'LATE',
        reason: 'Teacher correction on Day 7 within window',
      });
    expect(teacherDay7Correction.status).toBe(200);
    expect(teacherDay7Correction.body.data.status).toBe('LATE');

    // 2) Day 8 (2026-11-28T14:00 IST = 2026-11-28T08:30:00.000Z) -> Teacher correction is REFUSED (403)
    vi.setSystemTime(new Date('2026-11-28T08:30:00.000Z'));
    const tchTokenDay8 = await loginAs('TCH-5AA');
    const admTokenDay8 = await loginAs('ADM-5A');
    const teacherDay8Correction = await request(h.app)
      .patch(`/api/v1/teacher/attendance/${recA1Id}`)
      .set('Authorization', `Bearer ${tchTokenDay8}`)
      .send({
        status: 'PRESENT',
        reason: 'Teacher trying to edit on Day 8 after 7-day window',
      });
    expect(teacherDay8Correction.status).toBe(403);

    // 3) Day 8 (and beyond) -> Admin has NO time limit and is ALWAYS ALLOWED (200)
    const adminUnlimitedCorrection = await request(h.app)
      .patch(`/api/v1/admin/attendance/${recA1Id}`)
      .set('Authorization', `Bearer ${admTokenDay8}`)
      .send({
        status: 'PRESENT',
        reason: 'Admin override on Day 8 after 7-day teacher window (no time limit for Admin)',
      });
    expect(adminUnlimitedCorrection.status).toBe(200);
    expect(adminUnlimitedCorrection.body.data.status).toBe('PRESENT');
  });

  it('4. Permissions & Student own attendance view (D-16c): teacher denied on unassigned batch (403); student sees ONLY own attendance & per-batch percentage', async () => {
    const fx = await seedFixture();

    const clsA = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Batch A Class 1',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-20T09:00',
        scheduledEnd: '2026-11-20T10:00',
        isPublished: true,
      });
    const clsA2 = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Batch A Class 2',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-21T09:00',
        scheduledEnd: '2026-11-21T10:00',
        isPublished: true,
      });

    // Teacher B (unassigned to Batch A) denied GET & PUT attendance (403)
    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/classes/${clsA.body.data.id}/attendance`)
          .set('Authorization', `Bearer ${fx.tchBToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .put(`/api/v1/teacher/classes/${clsA.body.data.id}/attendance`)
          .set('Authorization', `Bearer ${fx.tchBToken}`)
          .send({ records: [{ studentUserId: fx.studentA1Id, status: 'PRESENT' }] })
      ).status,
    ).toBe(403);

    // Teacher A saves attendance: Student A1 PRESENT + ABSENT (50%); Student A2 ABSENT + ABSENT (0%)
    await request(h.app)
      .put(`/api/v1/teacher/classes/${clsA.body.data.id}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [
          { studentUserId: fx.studentA1Id, status: 'PRESENT' },
          { studentUserId: fx.studentA2Id, status: 'ABSENT' },
        ],
      });
    await request(h.app)
      .put(`/api/v1/teacher/classes/${clsA2.body.data.id}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [
          { studentUserId: fx.studentA1Id, status: 'ABSENT' },
          { studentUserId: fx.studentA2Id, status: 'ABSENT' },
        ],
      });

    // Student A1 sees ONLY own 2 records and 50% attendance for Batch A
    const stuA1Att = await request(h.app)
      .get('/api/v1/student/attendance')
      .set('Authorization', `Bearer ${fx.stuA1Token}`);
    expect(stuA1Att.status).toBe(200);
    expect(stuA1Att.body.data.records).toHaveLength(2);
    expect(stuA1Att.body.data.batchSummaries).toHaveLength(1);
    expect(stuA1Att.body.data.batchSummaries[0].attendancePercentage).toBe(50);

    // Student A1 cannot filter by Batch B (403) or access teacher/admin attendance endpoints (403)
    expect(
      (
        await request(h.app)
          .get(`/api/v1/student/attendance?batchId=${fx.batchBId}`)
          .set('Authorization', `Bearer ${fx.stuA1Token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .get(`/api/v1/teacher/classes/${clsA.body.data.id}/attendance`)
          .set('Authorization', `Bearer ${fx.stuA1Token}`)
      ).status,
    ).toBe(403);
  });

  it('5. CSV export (D-16f): enforces server-side batch permissions and escapes formula-injection characters (= + - @)', async () => {
    const fx = await seedFixture();

    // Update Student A1's name to a formula-injection payload
    await h.prisma.user.update({
      where: { id: fx.studentA1Id },
      data: { name: '=HYPERLINK("http://evil.test","Click")' },
    });

    const clsA = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'CSV Formula Test Class',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-20T10:00',
        scheduledEnd: '2026-11-20T11:00',
        isPublished: true,
      });

    await request(h.app)
      .put(`/api/v1/teacher/classes/${clsA.body.data.id}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [
          {
            studentUserId: fx.studentA1Id,
            status: 'PRESENT',
            note: '+CMD|\' /C calc\'!A0',
          },
          {
            studentUserId: fx.studentA2Id,
            status: 'LATE',
            note: '@SUM(1+1)',
          },
        ],
      });

    // Teacher B (not assigned to Batch A) requesting Batch A CSV -> 403
    const tchBDenied = await request(h.app)
      .get(`/api/v1/teacher/attendance/export.csv?batchId=${fx.batchAId}`)
      .set('Authorization', `Bearer ${fx.tchBToken}`);
    expect(tchBDenied.status).toBe(403);

    // Teacher B exporting without filter sees ZERO Batch A rows (only header)
    const tchBEmpty = await request(h.app)
      .get('/api/v1/teacher/attendance/export.csv')
      .set('Authorization', `Bearer ${fx.tchBToken}`);
    expect(tchBEmpty.status).toBe(200);
    expect(tchBEmpty.text).not.toContain('STU-5AA1');

    // Teacher A exports Batch A CSV -> formula cells prefixed with single quote (')
    const csvRes = await request(h.app)
      .get(`/api/v1/teacher/attendance/export.csv?batchId=${fx.batchAId}&from=2026-11-20&to=2026-11-20`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain("'=HYPERLINK");
    expect(csvRes.text).toContain("'+CMD|");
    expect(csvRes.text).toContain("'@SUM(1+1)");
    expect(csvRes.text).toContain('JEE');
  });

  it('6. Past-class attendance & percentage after transfer/drop/complete: past sheet retains students whose enrolment covered the class date, future sheet excludes them, and student percentage preserves history', async () => {
    const fx = await seedFixture();

    // Past class on 2026-11-10 and later class on 2026-11-20 in Batch A
    const pastCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Past Class Nov 10',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-10T10:00',
        scheduledEnd: '2026-11-10T11:00',
        isPublished: true,
      });
    const laterCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Later Class Nov 20',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-20T10:00',
        scheduledEnd: '2026-11-20T11:00',
        isPublished: true,
      });

    // Transfer Student A1 from Batch A to Batch B on 2026-11-15 (ends Batch A enrolment on 2026-11-15)
    const enrolA1 = await h.prisma.enrolment.findFirstOrThrow({
      where: { studentUserId: fx.studentA1Id, batchId: fx.batchAId, status: 'ACTIVE' },
    });
    const transfer = await request(h.app)
      .post(`/api/v1/admin/students/${fx.studentA1Id}/enrolments/transfer`)
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({
        fromEnrolmentId: enrolA1.id,
        toBatchId: fx.batchBId,
        endStatus: 'DROPPED',
        date: '2026-11-15',
        reason: 'Moved to Boards batch',
      });
    expect(transfer.status).toBe(200);

    // Past class (Nov 10) sheet STILL lists Student A1 (enrolment 2026-11-01..2026-11-15 covered Nov 10)
    const pastSheet = await request(h.app)
      .get(`/api/v1/teacher/classes/${pastCls.body.data.id}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(pastSheet.status).toBe(200);
    expect(
      pastSheet.body.data.rows.some(
        (r: { studentUserId: string }) => r.studentUserId === fx.studentA1Id,
      ),
    ).toBe(true);

    // Save attendance for Past Class (Nov 10) including Student A1
    const savePast = await request(h.app)
      .put(`/api/v1/teacher/classes/${pastCls.body.data.id}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        records: [
          { studentUserId: fx.studentA1Id, status: 'PRESENT' },
          { studentUserId: fx.studentA2Id, status: 'ABSENT' },
        ],
      });
    expect(savePast.status).toBe(200);

    // Later class (Nov 20) sheet EXCLUDES Student A1 (ended on Nov 15)
    const laterSheet = await request(h.app)
      .get(`/api/v1/teacher/classes/${laterCls.body.data.id}/attendance`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(
      laterSheet.body.data.rows.some(
        (r: { studentUserId: string }) => r.studentUserId === fx.studentA1Id,
      ),
    ).toBe(false);

    // Student A1's own attendance still includes the historical Batch A record and 100% percentage
    const stuAtt = await request(h.app)
      .get('/api/v1/student/attendance')
      .set('Authorization', `Bearer ${fx.stuA1Token}`);
    expect(stuAtt.status).toBe(200);
    expect(stuAtt.body.data.records).toHaveLength(1);
    const batchASum = stuAtt.body.data.batchSummaries.find(
      (b: { batchId: string }) => b.batchId === fx.batchAId,
    );
    expect(batchASum).toBeDefined();
    expect(batchASum.attendancePercentage).toBe(100);
  });
});
