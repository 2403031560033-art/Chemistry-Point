import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveIstReportRange } from '../src/modules/reports/reports.routes.js';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

describe('Phase 8A — Reports (Fees, Attendance, Tests, People), Navigation & Safe Permanent Delete', () => {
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

  async function loginAs(loginId: string, password = 'Password123!') {
    const res = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId, password })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  async function setupPhase8AFixture() {
    const admin = await seedUser(h.prisma, {
      loginId: 'CP-ADM-8A',
      role: 'ADMIN',
      name: 'Main Admin 8A',
      password: 'Password123!',
    });
    const admin2 = await seedUser(h.prisma, {
      loginId: 'CP-ADM-8B',
      role: 'ADMIN',
      name: 'Second Admin 8A',
      password: 'Password123!',
    });
    const manager = await seedUser(h.prisma, {
      loginId: 'MGR-8A',
      role: 'MANAGER',
      name: 'Manager 8A',
      password: 'Password123!',
    });
    const teacher = await seedUser(h.prisma, {
      loginId: 'TCH-8A',
      role: 'TEACHER',
      name: 'Dr. Verma 8A',
      password: 'Password123!',
    });
    const archivedTeacher = await seedUser(h.prisma, {
      loginId: 'TCH-ARC-8A',
      role: 'TEACHER',
      name: 'Prof. Archived 8A',
      status: 'ARCHIVED',
      password: 'Password123!',
    });
    const student1 = await seedUser(h.prisma, {
      loginId: 'STU-8A1',
      role: 'STUDENT',
      name: 'Aarav Singh',
      password: 'Password123!',
    });
    const student2 = await seedUser(h.prisma, {
      loginId: 'STU-8A2',
      role: 'STUDENT',
      name: 'Priya Sharma',
      password: 'Password123!',
    });
    const archivedStudent = await seedUser(h.prisma, {
      loginId: 'STU-ARC-8A',
      role: 'STUDENT',
      name: 'Rohan Archived',
      status: 'ARCHIVED',
      password: 'Password123!',
    });

    const subject = await h.prisma.subject.create({
      data: { name: 'Chemistry', nameNormalized: 'chemistry' },
    });
    await h.prisma.teacherProfile.createMany({
      data: [
        { userId: teacher.id, subjectId: subject.id },
        { userId: archivedTeacher.id, subjectId: subject.id },
      ],
    });
    const course = await h.prisma.course.create({
      data: { title: 'Class 12 Physical Chemistry', subjectId: subject.id },
    });

    const batch = await h.prisma.batch.create({
      data: {
        name: 'JEE Target 8A',
        code: 'JEE-8A',
        codeNormalized: 'jee-8a',
        type: 'NORMAL',
        examTrack: 'JEE',
      },
    });
    await h.prisma.batchCourse.create({
      data: { batchId: batch.id, courseId: course.id },
    });
    await h.prisma.batchTeacher.create({
      data: { batchId: batch.id, teacherUserId: teacher.id },
    });
    await h.prisma.enrolment.createMany({
      data: [
        {
          studentUserId: student1.id,
          batchId: batch.id,
          status: 'ACTIVE',
          startDate: new Date('2026-11-01T00:00:00.000Z'),
        },
        {
          studentUserId: student2.id,
          batchId: batch.id,
          status: 'ACTIVE',
          startDate: new Date('2026-11-01T00:00:00.000Z'),
        },
      ],
    });

    const adminToken = await loginAs('CP-ADM-8A');
    const mgrToken = await loginAs('MGR-8A');
    const tchToken = await loginAs('TCH-8A');
    const stuToken = await loginAs('STU-8A1');

    return {
      admin,
      admin2,
      manager,
      teacher,
      archivedTeacher,
      student1,
      student2,
      archivedStudent,
      subject,
      course,
      batch,
      adminToken,
      mgrToken,
      tchToken,
      stuToken,
    };
  }

  it('1. Empty database returns honest empty/zero states across all reports without fabricated data, and default date range uses current month in IST', async () => {
    await seedUser(h.prisma, {
      loginId: 'CP-ADM-EMPTY',
      role: 'ADMIN',
      name: 'Empty Admin',
      password: 'Password123!',
    });
    const adminToken = await loginAs('CP-ADM-EMPTY');

    // Verify IST current-month range resolver
    const range = resolveIstReportRange({ todayIst: '2026-11-24' });
    expect(range.from).toBe('2026-11-01');
    expect(range.to).toBe('2026-11-30');

    const feeRep = await request(h.app)
      .get('/api/v1/reports/fees?todayIst=2026-11-24')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(feeRep.body.data.summary.totalNetCollectedPaise).toBe(0);
    expect(feeRep.body.data.summary.activePaymentCount).toBe(0);
    expect(feeRep.body.data.summary.totalOutstandingPaise).toBe(0);
    expect(feeRep.body.data.summary.overdueInstalmentCount).toBe(0);
    expect(feeRep.body.data.payments).toEqual([]);

    const attRep = await request(h.app)
      .get('/api/v1/admin/reports/attendance?todayIst=2026-11-24')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(attRep.body.data.batches).toEqual([]);

    const testRep = await request(h.app)
      .get('/api/v1/admin/reports/tests?todayIst=2026-11-24')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(testRep.body.data.batches).toEqual([]);

    const peopleRep = await request(h.app)
      .get('/api/v1/admin/reports/people')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(peopleRep.body.data.userCounts.students.total).toBe(0);
    expect(peopleRep.body.data.userCounts.teachers.total).toBe(0);
    expect(peopleRep.body.data.studentsPerBatch).toEqual([]);
    expect(peopleRep.body.data.studentsPerCourse).toEqual([]);
  });

  it('2. Role access: Manager can view & export the Fee Collection report and is denied (403) on Attendance, Tests, and People reports; Teacher and Student are denied (403) on all reports', async () => {
    const f = await setupPhase8AFixture();

    // Manager allowed on /reports/fees and /reports/fees.csv
    const mgrFees = await request(h.app)
      .get('/api/v1/reports/fees')
      .set('Authorization', `Bearer ${f.mgrToken}`);
    expect(mgrFees.status).toBe(200);

    const mgrFeesCsv = await request(h.app)
      .get('/api/v1/reports/fees.csv')
      .set('Authorization', `Bearer ${f.mgrToken}`);
    expect(mgrFeesCsv.status).toBe(200);

    // Manager denied on Attendance, Tests, and People reports (403)
    for (const path of [
      '/api/v1/admin/reports/attendance',
      '/api/v1/admin/reports/tests',
      '/api/v1/admin/reports/people',
    ]) {
      const denied = await request(h.app)
        .get(path)
        .set('Authorization', `Bearer ${f.mgrToken}`);
      expect(denied.status).toBe(403);
    }

    // Teacher and Student denied on ALL report endpoints (403)
    for (const token of [f.tchToken, f.stuToken]) {
      for (const path of [
        '/api/v1/reports/fees',
        '/api/v1/reports/fees.csv',
        '/api/v1/admin/reports/attendance',
        '/api/v1/admin/reports/tests',
        '/api/v1/admin/reports/people',
      ]) {
        const denied = await request(h.app)
          .get(path)
          .set('Authorization', `Bearer ${token}`);
        expect(denied.status).toBe(403);
      }
    }
  });

  it('3. Report numbers match underlying records: Fee collection net of reversals, method split, overdue instalments & CSV export; Attendance % formula; Test averages & attempted/not-attempted counts; People active vs archived counts', async () => {
    const f = await setupPhase8AFixture();

    // --- A. FEES SETUP ---
    // Configure fee plan: 1,200,000 paise (₹12,000) in 2 instalments due on day 10
    await request(h.app)
      .put(`/api/v1/admin/courses/${f.course.id}/fee-plan`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        totalFeePaise: 1_200_000,
        instalmentCount: 2,
        dueDayOfMonth: 10,
      })
      .expect(200);

    // Create fee account for student1 starting 2026-10 (so Oct 10 & Nov 10 instalments are both overdue on 2026-11-24)
    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        studentUserId: f.student1.id,
        courseId: f.course.id,
        startMonth: '2026-10',
      })
      .expect(201);
    const accountId = accRes.body.data.id as string;

    // Payment 1: 600,000 paise via UPI on 2026-11-12 (covers 1st instalment completely)
    await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments?todayIst=2026-11-24`)
      .set('Authorization', `Bearer ${f.mgrToken}`)
      .send({
        amountPaise: 600_000,
        method: 'UPI',
        paymentDate: '2026-11-12',
        reference: 'UPI-NOV-1',
      })
      .expect(201);

    // Payment 2: 200,000 paise via CASH on 2026-11-15
    const pay2Res = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments?todayIst=2026-11-24`)
      .set('Authorization', `Bearer ${f.mgrToken}`)
      .send({
        amountPaise: 200_000,
        method: 'CASH',
        paymentDate: '2026-11-15',
      })
      .expect(201);
    const pay2Id = pay2Res.body.data.paymentEntryId as string;

    // Reverse Payment 2! (Must be excluded from net collection)
    await request(h.app)
      .post(`/api/v1/admin/fees/payments/${pay2Id}/reverse`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ reason: 'Cash entry mistake' })
      .expect(200);

    // Verify Fee Collection Report for Nov 2026 (as of todayIst=2026-11-24)
    const feeReport = await request(h.app)
      .get('/api/v1/reports/fees?from=2026-11-01&to=2026-11-30&todayIst=2026-11-24')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .expect(200);

    expect(feeReport.body.data.summary.totalGrossPaise).toBe(800_000);
    expect(feeReport.body.data.summary.totalReversedPaise).toBe(200_000);
    expect(feeReport.body.data.summary.totalNetCollectedPaise).toBe(600_000);
    expect(feeReport.body.data.summary.activePaymentCount).toBe(1);
    expect(feeReport.body.data.summary.reversedPaymentCount).toBe(1);
    expect(feeReport.body.data.summary.totalOutstandingPaise).toBe(600_000);
    // 2nd instalment (due 2026-11-10, 600,000 paise) is unpaid and overdue on 2026-11-24
    expect(feeReport.body.data.summary.overdueInstalmentCount).toBe(1);
    expect(feeReport.body.data.summary.overdueInstalmentAmountPaise).toBe(600_000);

    const upiRow = feeReport.body.data.byMethod.find((m: { method: string }) => m.method === 'UPI');
    const cashRow = feeReport.body.data.byMethod.find((m: { method: string }) => m.method === 'CASH');
    expect(upiRow.netCollectedPaise).toBe(600_000);
    expect(upiRow.activePaymentCount).toBe(1);
    expect(cashRow.netCollectedPaise).toBe(0);
    expect(cashRow.activePaymentCount).toBe(0);
    expect(cashRow.reversedPaymentCount).toBe(1);

    // CSV export includes headers and payment rows
    const csvRes = await request(h.app)
      .get('/api/v1/reports/fees.csv?from=2026-11-01&to=2026-11-30&todayIst=2026-11-24')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .expect(200);
    expect(csvRes.text).toContain('Receipt Number');
    expect(csvRes.text).toContain('UPI-NOV-1');

    // --- B. ATTENDANCE SETUP & REPORT (IST Boundary Check) ---
    // Class on 2026-11-15 at 00:15 IST = 2026-11-14T18:45:00.000Z (UTC is Nov 14, IST is Nov 15!)
    const clsNov15Ist = await h.prisma.classSession.create({
      data: {
        batchId: f.batch.id,
        courseId: f.course.id,
        teacherUserId: f.teacher.id,
        title: 'Early Morning IST Class',
        classType: 'OFFLINE',
        status: 'COMPLETED',
        isPublished: true,
        scheduledStart: new Date('2026-11-14T18:45:00.000Z'), // 2026-11-15 00:15 IST
        scheduledEnd: new Date('2026-11-14T19:45:00.000Z'),
      },
    });

    // Save attendance: student1 = PRESENT, student2 = ABSENT -> (1 + 0)/2 = 50%
    await request(h.app)
      .put(`/api/v1/admin/classes/${clsNov15Ist.id}/attendance`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        records: [
          { studentUserId: f.student1.id, status: 'PRESENT' },
          { studentUserId: f.student2.id, status: 'ABSENT' },
        ],
      })
      .expect(200);

    // Querying from=2026-11-15&to=2026-11-15 (IST!) includes clsNov15Ist even though its UTC date is 2026-11-14
    const attReport = await request(h.app)
      .get('/api/v1/admin/reports/attendance?from=2026-11-15&to=2026-11-15')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .expect(200);
    const batchAtt = attReport.body.data.batches.find(
      (b: { batchId: string }) => b.batchId === f.batch.id,
    );
    expect(batchAtt.classSessionCount).toBe(1);
    expect(batchAtt.totalMarkedRecords).toBe(2);
    expect(batchAtt.presentCount).toBe(1);
    expect(batchAtt.absentCount).toBe(1);
    expect(batchAtt.attendancePercentage).toBe(50);

    // Querying from=2026-11-14&to=2026-11-14 (IST) excludes clsNov15Ist
    const attNov14 = await request(h.app)
      .get('/api/v1/admin/reports/attendance?from=2026-11-14&to=2026-11-14')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .expect(200);
    const batchAttNov14 = attNov14.body.data.batches.find(
      (b: { batchId: string }) => b.batchId === f.batch.id,
    );
    expect(batchAttNov14.classSessionCount).toBe(0);
    expect(batchAttNov14.attendancePercentage).toBeNull();

    // --- C. TESTS SETUP & REPORT ---
    const test1 = await h.prisma.assessment.create({
      data: {
        batchId: f.batch.id,
        courseId: f.course.id,
        createdById: f.teacher.id,
        type: 'TEST',
        title: 'Published Test 8A',
        status: 'PUBLISHED',
        resultsPublished: true,
        resultsPublishedAt: new Date('2026-11-16T10:00:00.000Z'),
        startAt: new Date('2026-11-16T08:00:00.000Z'),
        endAt: new Date('2026-11-16T09:00:00.000Z'),
        durationMinutes: 60,
        marksPerCorrect: 4,
      },
    });
    // student1 attempted and scored 80/100 (80%); student2 did not attempt
    await h.prisma.assessmentAttempt.create({
      data: {
        assessmentId: test1.id,
        studentUserId: f.student1.id,
        attemptNumber: 1,
        status: 'SUBMITTED',
        totalMarks: 80,
        maxMarks: 100,
      },
    });

    const testsReport = await request(h.app)
      .get('/api/v1/admin/reports/tests?from=2026-11-01&to=2026-11-30')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .expect(200);
    const batchTestRow = testsReport.body.data.batches.find(
      (b: { batchId: string }) => b.batchId === f.batch.id,
    );
    expect(batchTestRow.publishedAssessmentCount).toBe(1);
    expect(batchTestRow.attemptedCount).toBe(1);
    expect(batchTestRow.notAttemptedCount).toBe(1);
    expect(batchTestRow.averagePublishedPercentage).toBe(80);

    // --- D. PEOPLE REPORT ---
    const peopleReport = await request(h.app)
      .get('/api/v1/admin/reports/people')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .expect(200);
    expect(peopleReport.body.data.userCounts.students.active).toBe(2);
    expect(peopleReport.body.data.userCounts.students.archived).toBe(1);
    expect(peopleReport.body.data.userCounts.teachers.active).toBe(1);
    expect(peopleReport.body.data.userCounts.teachers.archived).toBe(1);
    expect(peopleReport.body.data.studentsPerBatch[0].activeStudents).toBe(2);
    expect(peopleReport.body.data.studentsPerCourse[0].activeStudentCount).toBe(2);
  });

  it('4. Safe permanent delete: requires typed loginId & reason; refuses ADMIN accounts; refuses STUDENT/TEACHER/MANAGER with any blocking record; allows deleting clean mistaken accounts; preserves audit entries; reserves deleted login ID forever', async () => {
    const f = await setupPhase8AFixture();

    // 1. ADMIN account cannot be permanently deleted (400 ADMIN_DELETE_NOT_ALLOWED)
    const delAdmin = await request(h.app)
      .delete(`/api/v1/admin/users/${f.admin2.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        confirmLoginId: 'CP-ADM-8B',
        reason: 'Trying to delete an admin',
      });
    expect(delAdmin.status).toBe(400);
    expect(delAdmin.body.code).toBe('ADMIN_DELETE_NOT_ALLOWED');

    // 2. Clean mistaken student account: wrong confirmLoginId or blank reason is rejected (400)
    const mistakenStu = await seedUser(h.prisma, {
      loginId: 'STU-MISTAKE-1',
      role: 'STUDENT',
      name: 'Mistaken Student',
      password: 'Password123!',
    });

    const wrongConfirm = await request(h.app)
      .delete(`/api/v1/admin/students/${mistakenStu.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        confirmLoginId: 'WRONG-ID',
        reason: 'Created by mistake',
      });
    expect(wrongConfirm.status).toBe(400);
    expect(wrongConfirm.body.code).toBe('CONFIRM_LOGIN_ID_MISMATCH');

    const blankReason = await request(h.app)
      .delete(`/api/v1/admin/students/${mistakenStu.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        confirmLoginId: 'STU-MISTAKE-1',
        reason: '   ',
      });
    expect(blankReason.status).toBe(400);

    // 3. Blocking record check for STUDENT:
    // student1 has an enrolment -> refused with 409 CANNOT_DELETE_ACCOUNT_WITH_RECORDS and message telling Admin to Archive
    const delEnrolledStu = await request(h.app)
      .delete(`/api/v1/admin/students/${f.student1.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        confirmLoginId: 'STU-8A1',
        reason: 'Try delete enrolled student',
      });
    expect(delEnrolledStu.status).toBe(409);
    expect(delEnrolledStu.body.code).toBe('CANNOT_DELETE_ACCOUNT_WITH_RECORDS');
    expect(delEnrolledStu.body.message).toMatch(/Archive/i);

    // Student with a fee account (and no enrolment) -> refused (409)
    const stuWithFee = await seedUser(h.prisma, {
      loginId: 'STU-WITH-FEE',
      role: 'STUDENT',
      name: 'Student With Fee',
      password: 'Password123!',
    });
    await h.prisma.feeAccount.create({
      data: {
        studentUserId: stuWithFee.id,
        courseId: f.course.id,
        startMonth: '2026-11',
        totalFeePaise: 100_000,
        instalmentCount: 1,
        dueDayOfMonth: 10,
        createdById: f.admin.id,
      },
    });
    const delFeeStu = await request(h.app)
      .delete(`/api/v1/admin/students/${stuWithFee.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'STU-WITH-FEE', reason: 'Has fee account' });
    expect(delFeeStu.status).toBe(409);
    expect(delFeeStu.body.code).toBe('CANNOT_DELETE_ACCOUNT_WITH_RECORDS');

    // Student with an attendance record -> refused (409)
    const stuWithAtt = await seedUser(h.prisma, {
      loginId: 'STU-WITH-ATT',
      role: 'STUDENT',
      name: 'Student With Attendance',
      password: 'Password123!',
    });
    const cls = await h.prisma.classSession.create({
      data: {
        batchId: f.batch.id,
        courseId: f.course.id,
        teacherUserId: f.teacher.id,
        title: 'Class 8A',
        classType: 'OFFLINE',
        status: 'COMPLETED',
        isPublished: true,
        scheduledStart: new Date('2026-11-10T10:00:00.000Z'),
        scheduledEnd: new Date('2026-11-10T11:00:00.000Z'),
      },
    });
    await h.prisma.attendanceRecord.create({
      data: {
        classId: cls.id,
        studentUserId: stuWithAtt.id,
        status: 'PRESENT',
        markedById: f.teacher.id,
      },
    });
    const delAttStu = await request(h.app)
      .delete(`/api/v1/admin/students/${stuWithAtt.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'STU-WITH-ATT', reason: 'Has attendance' });
    expect(delAttStu.status).toBe(409);

    // Student with an assessment attempt -> refused (409)
    const stuWithAttempt = await seedUser(h.prisma, {
      loginId: 'STU-WITH-ATTEMPT',
      role: 'STUDENT',
      name: 'Student With Attempt',
      password: 'Password123!',
    });
    const testAss = await h.prisma.assessment.create({
      data: {
        batchId: f.batch.id,
        courseId: f.course.id,
        createdById: f.teacher.id,
        type: 'TEST',
        title: 'Test 8A',
        status: 'PUBLISHED',
        startAt: new Date('2026-11-10T10:00:00.000Z'),
        endAt: new Date('2026-11-10T11:00:00.000Z'),
        durationMinutes: 60,
        marksPerCorrect: 4,
      },
    });
    await h.prisma.assessmentAttempt.create({
      data: {
        assessmentId: testAss.id,
        studentUserId: stuWithAttempt.id,
        attemptNumber: 1,
        status: 'SUBMITTED',
        totalMarks: 4,
        maxMarks: 4,
      },
    });
    const delAttemptStu = await request(h.app)
      .delete(`/api/v1/admin/students/${stuWithAttempt.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'STU-WITH-ATTEMPT', reason: 'Has attempt' });
    expect(delAttemptStu.status).toBe(409);

    // Student with planner data -> refused (409)
    const stuWithPlanner = await seedUser(h.prisma, {
      loginId: 'STU-WITH-PLANNER',
      role: 'STUDENT',
      name: 'Student With Planner',
      password: 'Password123!',
    });
    await h.prisma.rankerWeeklyCheckIn.create({
      data: {
        studentUserId: stuWithPlanner.id,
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
    const delPlannerStu = await request(h.app)
      .delete(`/api/v1/admin/students/${stuWithPlanner.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'STU-WITH-PLANNER', reason: 'Has planner' });
    expect(delPlannerStu.status).toBe(409);

    // 4. Blocking record check for TEACHER:
    // 4a. f.teacher has scheduled classes, assessments & batch assignments -> refused (409)
    const delBusyTeacher = await request(h.app)
      .delete(`/api/v1/admin/teachers/${f.teacher.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'TCH-8A', reason: 'Busy teacher' });
    expect(delBusyTeacher.status).toBe(409);
    expect(delBusyTeacher.body.code).toBe('CANNOT_DELETE_ACCOUNT_WITH_RECORDS');

    // 4b. Teacher with study material only -> refused (409)
    const tchMat = await seedUser(h.prisma, {
      loginId: 'TCH-WITH-MAT',
      role: 'TEACHER',
      name: 'Teacher With Material',
      password: 'Password123!',
    });
    await h.prisma.studyMaterial.create({
      data: {
        title: 'Notes 8A',
        batchId: f.batch.id,
        courseId: f.course.id,
        uploadedById: tchMat.id,
        bucket: 'test-bucket',
        storagePath: 'materials/test-8a.pdf',
        originalName: 'test-8a.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      },
    });
    const delMatTeacher = await request(h.app)
      .delete(`/api/v1/admin/teachers/${tchMat.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'TCH-WITH-MAT', reason: 'Has material' });
    expect(delMatTeacher.status).toBe(409);

    // 4c. Teacher with recorded lecture only -> refused (409)
    const tchLec = await seedUser(h.prisma, {
      loginId: 'TCH-WITH-LEC',
      role: 'TEACHER',
      name: 'Teacher With Lecture',
      password: 'Password123!',
    });
    await h.prisma.recordedLecture.create({
      data: {
        title: 'Lecture 8A',
        batchId: f.batch.id,
        courseId: f.course.id,
        uploadedById: tchLec.id,
        youtubeVideoId: 'dQw4w9WgXcQ',
      },
    });
    const delLecTeacher = await request(h.app)
      .delete(`/api/v1/admin/teachers/${tchLec.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'TCH-WITH-LEC', reason: 'Has lecture' });
    expect(delLecTeacher.status).toBe(409);

    // 4d. Teacher with Ranker recommendation only -> refused (409)
    const tchRec = await seedUser(h.prisma, {
      loginId: 'TCH-WITH-REC',
      role: 'TEACHER',
      name: 'Teacher With Recommendation',
      password: 'Password123!',
    });
    await h.prisma.rankerRecommendation.create({
      data: {
        studentUserId: f.student1.id,
        teacherUserId: tchRec.id,
        batchId: f.batch.id,
        note: 'Top scorer',
        averagePercentage: 90,
        publishedResultCount: 1,
      },
    });
    const delRecTeacher = await request(h.app)
      .delete(`/api/v1/admin/teachers/${tchRec.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'TCH-WITH-REC', reason: 'Has recommendation' });
    expect(delRecTeacher.status).toBe(409);

    // Clean unused teacher (archivedTeacher has no classes, materials, lectures, assessments, recommendations, or batch assignments) -> allowed!
    const delCleanTeacher = await request(h.app)
      .delete(`/api/v1/admin/teachers/${f.archivedTeacher.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        confirmLoginId: 'TCH-ARC-8A',
        reason: 'Created duplicate teacher account by mistake',
      });
    expect(delCleanTeacher.status).toBe(200);

    // 5. Blocking record check for MANAGER:
    // Record a payment with f.manager -> then trying to delete f.manager is refused (409)
    const mgrFeeAcc = await h.prisma.feeAccount.findFirstOrThrow({
      where: { studentUserId: stuWithFee.id },
    });
    const mgrInstalment = await h.prisma.feeInstalment.create({
      data: {
        feeAccountId: mgrFeeAcc.id,
        instalmentNumber: 1,
        dueDate: '2026-11-10',
        amountPaise: 100_000,
      },
    });
    await request(h.app)
      .post(`/api/v1/fees/accounts/${mgrFeeAcc.id}/payments?todayIst=2026-11-24`)
      .set('Authorization', `Bearer ${f.mgrToken}`)
      .send({
        amountPaise: 50_000,
        method: 'CASH',
        paymentDate: '2026-11-20',
      })
      .expect(201);
    expect(mgrInstalment.id).toBeTruthy();

    const delBusyMgr = await request(h.app)
      .delete(`/api/v1/admin/managers/${f.manager.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'MGR-8A', reason: 'Recorded payment' });
    expect(delBusyMgr.status).toBe(409);
    expect(delBusyMgr.body.code).toBe('CANNOT_DELETE_ACCOUNT_WITH_RECORDS');

    // Clean unused manager -> allowed!
    const cleanMgr = await seedUser(h.prisma, {
      loginId: 'MGR-CLEAN-8A',
      role: 'MANAGER',
      name: 'Clean Manager',
      password: 'Password123!',
    });
    const delCleanMgr = await request(h.app)
      .delete(`/api/v1/admin/managers/${cleanMgr.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ confirmLoginId: 'MGR-CLEAN-8A', reason: 'Mistaken manager account' });
    expect(delCleanMgr.status).toBe(200);

    // 6. Permanently delete the clean mistaken student (`STU-MISTAKE-1`)
    const delCleanStu = await request(h.app)
      .delete(`/api/v1/admin/students/${mistakenStu.id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        confirmLoginId: 'STU-MISTAKE-1',
        reason: 'Duplicate student entry created by mistake',
      });
    expect(delCleanStu.status).toBe(200);
    expect(delCleanStu.body.data.loginId).toBe('STU-MISTAKE-1');

    // Verify audit entry survives and keeps a snapshot of the deleted person's loginId, name, role, actor, and reason
    const auditRow = await h.prisma.auditLog.findFirst({
      where: {
        action: 'USER_PERMANENTLY_DELETED',
        entityId: mistakenStu.id,
      },
    });
    expect(auditRow).toBeTruthy();
    expect(auditRow!.actorId).toBe(f.admin.id);
    expect(auditRow!.reason).toBe('Duplicate student entry created by mistake');
    expect(auditRow!.before).toMatchObject({
      loginId: 'STU-MISTAKE-1',
      name: 'Mistaken Student',
      role: 'STUDENT',
    });

    // 7. Deleted login ID (`STU-MISTAKE-1`, even in lowercase) stays reserved and CANNOT be reused for any role
    const reuseStu = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        loginId: 'stu-mistake-1',
        name: 'New Person Trying Old ID',
        initialPassword: 'Password123!',
      });
    expect(reuseStu.status).toBe(409);
    expect(reuseStu.body.code).toBe('LOGIN_ID_TAKEN');

    const reuseGenericUser = await request(h.app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        role: 'STUDENT',
        loginId: 'STU-MISTAKE-1',
        name: 'Another Person',
        initialPassword: 'Password123!',
      });
    expect(reuseGenericUser.status).toBe(409);
    expect(reuseGenericUser.body.code).toBe('LOGIN_ID_TAKEN');
  });
});
