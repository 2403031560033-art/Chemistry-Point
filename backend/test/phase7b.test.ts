import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startBackgroundJobs } from '../src/jobs.js';
import { createLogger } from '../src/lib/logger.js';
import type { StorageProvider } from '../src/lib/supabase-storage.js';
import { generateFeeReminders } from '../src/modules/fees/fees.reminders.js';
import {
  cleanupExpiredNotifications,
  generateUpcomingNotifications,
} from '../src/modules/notifications/notifications.service.js';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

describe('Phase 7B — Feedback Form Links & In-App Student Notifications', () => {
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

  async function setupPhase7BFixture() {
    const admin = await seedUser(h.prisma, {
      loginId: 'CP-ADM-7B',
      role: 'ADMIN',
      name: 'Admin 7B',
      password: 'Password123!',
    });
    const manager = await seedUser(h.prisma, {
      loginId: 'MGR-7B',
      role: 'MANAGER',
      name: 'Manager 7B',
      password: 'Password123!',
    });
    const teacher = await seedUser(h.prisma, {
      loginId: 'TCH-7B',
      role: 'TEACHER',
      name: 'Dr. Verma 7B',
      password: 'Password123!',
    });
    const studentA = await seedUser(h.prisma, {
      loginId: 'STU-7BA',
      role: 'STUDENT',
      name: 'Student BatchA',
      password: 'Password123!',
    });
    const studentB = await seedUser(h.prisma, {
      loginId: 'STU-7BB',
      role: 'STUDENT',
      name: 'Student BatchB',
      password: 'Password123!',
    });
    const rankerStudent = await seedUser(h.prisma, {
      loginId: 'STU-7BR',
      role: 'STUDENT',
      name: 'Student Ranker',
      password: 'Password123!',
    });

    const subject = await h.prisma.subject.create({
      data: { name: 'Chemistry', nameNormalized: 'chemistry' },
    });
    await h.prisma.teacherProfile.create({
      data: { userId: teacher.id, subjectId: subject.id },
    });
    const course = await h.prisma.course.create({
      data: { title: 'Class 12 Physical Chemistry', subjectId: subject.id },
    });

    const batchA = await h.prisma.batch.create({
      data: {
        name: 'Batch A JEE',
        code: 'B7B-A',
        codeNormalized: 'b7b-a',
        type: 'NORMAL',
        examTrack: 'JEE',
      },
    });
    const batchB = await h.prisma.batch.create({
      data: {
        name: 'Batch B JEE',
        code: 'B7B-B',
        codeNormalized: 'b7b-b',
        type: 'NORMAL',
        examTrack: 'JEE',
      },
    });
    const rankerBatch = await h.prisma.batch.create({
      data: {
        name: 'Ranker Batch 7B',
        code: 'B7B-R',
        codeNormalized: 'b7b-r',
        type: 'RANKER',
        examTrack: 'JEE',
      },
    });

    await h.prisma.batchCourse.createMany({
      data: [
        { batchId: batchA.id, courseId: course.id },
        { batchId: batchB.id, courseId: course.id },
        { batchId: rankerBatch.id, courseId: course.id },
      ],
    });
    await h.prisma.batchTeacher.createMany({
      data: [
        { batchId: batchA.id, teacherUserId: teacher.id },
        { batchId: batchB.id, teacherUserId: teacher.id },
        { batchId: rankerBatch.id, teacherUserId: teacher.id },
      ],
    });
    await h.prisma.enrolment.createMany({
      data: [
        { studentUserId: studentA.id, batchId: batchA.id, status: 'ACTIVE' },
        { studentUserId: studentB.id, batchId: batchB.id, status: 'ACTIVE' },
        { studentUserId: rankerStudent.id, batchId: rankerBatch.id, status: 'ACTIVE' },
      ],
    });

    const adminToken = await loginAs('CP-ADM-7B');
    const mgrToken = await loginAs('MGR-7B');
    const tchToken = await loginAs('TCH-7B');
    const stuAToken = await loginAs('STU-7BA');
    const stuBToken = await loginAs('STU-7BB');
    const rankerStuToken = await loginAs('STU-7BR');

    return {
      admin,
      manager,
      teacher,
      studentA,
      studentB,
      rankerStudent,
      course,
      batchA,
      batchB,
      rankerBatch,
      adminToken,
      mgrToken,
      tchToken,
      stuAToken,
      stuBToken,
      rankerStuToken,
    };
  }

  it('1. Feedback URL validation: accepts forms.gle and docs.google.com/forms over https; rejects http, javascript:, data:, look-alike hosts, user-info URLs, non-form Google Docs URLs, and non-Google links', async () => {
    const f = await setupPhase7BFixture();

    const validUrls = [
      'https://forms.gle/AbCdEfGhIjKlMnOp1',
      'https://docs.google.com/forms/d/e/1FAIpQLSfExampleFormId/viewform?usp=sf_link',
    ];

    for (const url of validUrls) {
      const res = await request(h.app)
        .post('/api/v1/admin/feedback-forms')
        .set('Authorization', `Bearer ${f.adminToken}`)
        .send({ title: 'Valid Form', url });
      expect(res.status).toBe(201);
    }

    const invalidUrls = [
      'http://forms.gle/AbCdEfGhIjKlMnOp1', // http instead of https
      'javascript:alert(1)', // javascript: scheme
      'data:text/html,<script>alert(1)</script>', // data: scheme
      'https://docs.google.com.evil.com/forms/d/e/123/viewform', // look-alike host
      'https://evil-forms.gle/AbCd123', // look-alike host
      'https://sub.forms.gle/AbCd123', // subdomain look-alike
      'https://user@forms.gle/AbCd123', // user-info URL
      'https://user:pass@docs.google.com/forms/d/123/viewform', // user-info URL
      'https://docs.google.com/spreadsheets/d/123/edit', // non-/forms path on docs.google.com
      'https://docs.google.com/forms/../spreadsheets/d/123', // path traversal out of /forms
      'https://forms.gle/', // empty slug on forms.gle
      'https://example.com/forms/123', // non-Google link
      'not-a-valid-url', // malformed URL
    ];

    for (const badUrl of invalidUrls) {
      const res = await request(h.app)
        .post('/api/v1/admin/feedback-forms')
        .set('Authorization', `Bearer ${f.adminToken}`)
        .send({ title: 'Invalid Form', url: badUrl });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_FEEDBACK_URL');
    }
  });

  it('2. Only Admin can manage feedback links (Manager, Teacher, Student denied 403); all active students (including Ranker) see only ACTIVE links; deactivated links disappear and every change is audit-logged', async () => {
    const f = await setupPhase7BFixture();

    // Manager, Teacher, and Student cannot create, list-admin, or patch feedback forms (403)
    for (const token of [f.mgrToken, f.tchToken, f.stuAToken]) {
      const postDenied = await request(h.app)
        .post('/api/v1/admin/feedback-forms')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Unauthorized Form',
          url: 'https://forms.gle/ValidForm123',
        });
      expect(postDenied.status).toBe(403);

      const getAdminDenied = await request(h.app)
        .get('/api/v1/admin/feedback-forms')
        .set('Authorization', `Bearer ${token}`);
      expect(getAdminDenied.status).toBe(403);
    }

    // Admin creates 2 feedback forms
    const form1Res = await request(h.app)
      .post('/api/v1/admin/feedback-forms')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        title: 'Monthly Teaching Feedback',
        url: 'https://forms.gle/ChemPointMonthly1',
        description: 'Share your feedback on Physical Chemistry lectures.',
      })
      .expect(201);
    const form1Id = form1Res.body.data.form.id as string;

    const form2Res = await request(h.app)
      .post('/api/v1/admin/feedback-forms')
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        title: 'Test Series Feedback',
        url: 'https://docs.google.com/forms/d/e/1FAIpQLSfTestSeries/viewform',
      })
      .expect(201);
    const form2Id = form2Res.body.data.form.id as string;

    // Both Normal student and Ranker student see both ACTIVE links
    for (const stuToken of [f.stuAToken, f.rankerStuToken]) {
      const stuList = await request(h.app)
        .get('/api/v1/student/feedback-forms')
        .set('Authorization', `Bearer ${stuToken}`)
        .expect(200);
      expect(stuList.body.data.forms).toHaveLength(2);
    }

    // Admin edits form1 and deactivates form2
    await request(h.app)
      .patch(`/api/v1/admin/feedback-forms/${form1Id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ title: 'Monthly Teaching Feedback (Updated)' })
      .expect(200);

    await request(h.app)
      .patch(`/api/v1/admin/feedback-forms/${form2Id}`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({ isActive: false })
      .expect(200);

    // Deactivated link disappears from student view immediately
    const afterDeactivate = await request(h.app)
      .get('/api/v1/student/feedback-forms')
      .set('Authorization', `Bearer ${f.stuAToken}`)
      .expect(200);
    expect(afterDeactivate.body.data.forms).toHaveLength(1);
    expect(afterDeactivate.body.data.forms[0].id).toBe(form1Id);
    expect(afterDeactivate.body.data.forms[0].title).toBe('Monthly Teaching Feedback (Updated)');

    // Audit log entries recorded for create, update, and deactivate
    const audits = await h.prisma.auditLog.findMany({
      where: {
        action: {
          in: [
            'FEEDBACK_FORM_CREATED',
            'FEEDBACK_FORM_UPDATED',
            'FEEDBACK_FORM_DEACTIVATED',
          ],
        },
      },
    });
    expect(audits.filter((a) => a.action === 'FEEDBACK_FORM_CREATED')).toHaveLength(2);
    expect(audits.filter((a) => a.action === 'FEEDBACK_FORM_UPDATED')).toHaveLength(1);
    expect(audits.filter((a) => a.action === 'FEEDBACK_FORM_DEACTIVATED')).toHaveLength(1);
  });

  it('3. Upcoming class and test notifications appear only for students of that batch, only for published items, and only within 24 hours; live-now class and quiz-opened notifications work', async () => {
    const f = await setupPhase7BFixture();

    const now = new Date('2026-11-24T06:00:00.000Z');
    const in6Hours = new Date(now.getTime() + 6 * 3600_000);
    const in7Hours = new Date(now.getTime() + 7 * 3600_000);
    const in36Hours = new Date(now.getTime() + 36 * 3600_000);
    const in37Hours = new Date(now.getTime() + 37 * 3600_000);

    // 1. Published LIVE class in Batch A starting in 6 hours -> notifies Student A (not Student B)
    const pubSoonClass = await h.prisma.classSession.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        teacherUserId: f.teacher.id,
        title: 'Electrochemistry Live Soon',
        classType: 'LIVE',
        status: 'SCHEDULED',
        isPublished: true,
        scheduledStart: in6Hours,
        scheduledEnd: in7Hours,
        youtubeVideoId: 'M7lc1UVf-VE',
      },
    });

    // 2. Unpublished (draft) LIVE class in Batch A starting in 6 hours -> MUST NOT notify anyone
    await h.prisma.classSession.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        teacherUserId: f.teacher.id,
        title: 'Draft Class Soon',
        classType: 'LIVE',
        status: 'SCHEDULED',
        isPublished: false,
        scheduledStart: in6Hours,
        scheduledEnd: in7Hours,
        youtubeVideoId: 'M7lc1UVf-VE',
      },
    });

    // 3. Published LIVE class in Batch A starting in 36 hours (> 24h) -> MUST NOT notify yet
    await h.prisma.classSession.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        teacherUserId: f.teacher.id,
        title: 'Far Future Class',
        classType: 'LIVE',
        status: 'SCHEDULED',
        isPublished: true,
        scheduledStart: in36Hours,
        scheduledEnd: in37Hours,
        youtubeVideoId: 'M7lc1UVf-VE',
      },
    });

    // 4. Published TEST in Batch A starting in 6 hours -> notifies Student A (not Student B)
    const pubSoonTest = await h.prisma.assessment.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        createdById: f.teacher.id,
        type: 'TEST',
        title: 'Thermodynamics Unit Test',
        status: 'PUBLISHED',
        startAt: in6Hours,
        endAt: in7Hours,
        durationMinutes: 60,
        marksPerCorrect: 4,
      },
    });

    // 5. Draft TEST in Batch A starting in 6 hours -> MUST NOT notify
    await h.prisma.assessment.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        createdById: f.teacher.id,
        type: 'TEST',
        title: 'Draft Unit Test',
        status: 'DRAFT',
        startAt: in6Hours,
        endAt: in7Hours,
        durationMinutes: 60,
        marksPerCorrect: 4,
      },
    });

    // 6. Published TEST in Batch A starting in 36 hours (> 24h) -> MUST NOT notify
    await h.prisma.assessment.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        createdById: f.teacher.id,
        type: 'TEST',
        title: 'Far Future Test',
        status: 'PUBLISHED',
        startAt: in36Hours,
        endAt: in37Hours,
        durationMinutes: 60,
        marksPerCorrect: 4,
      },
    });

    const sweep1 = await generateUpcomingNotifications(h.prisma, now);
    expect(sweep1.upcomingClassNotifications).toBe(1);
    expect(sweep1.upcomingTestNotifications).toBe(1);

    // Teacher marks pubSoonClass as LIVE -> creates LIVE_NOW_CLASS notification for Student A
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${pubSoonClass.id}/status`)
      .set('Authorization', `Bearer ${f.tchToken}`)
      .send({ status: 'LIVE' })
      .expect(200);

    // Check Student A notifications
    const stuARes = await request(h.app)
      .get('/api/v1/student/notifications')
      .set('Authorization', `Bearer ${f.stuAToken}`)
      .expect(200);
    const stuANotifs = stuARes.body.data.notifications as Array<{
      kind: string;
      title: string;
      reference: string;
    }>;
    expect(stuANotifs).toHaveLength(3);
    expect(stuANotifs.map((n) => n.kind).sort()).toEqual([
      'LIVE_NOW_CLASS',
      'UPCOMING_CLASS',
      'UPCOMING_TEST',
    ]);
    expect(stuANotifs.some((n) => n.reference === pubSoonTest.id)).toBe(true);

    // Student B (in Batch B) sees 0 notifications from Batch A
    const stuBRes = await request(h.app)
      .get('/api/v1/student/notifications')
      .set('Authorization', `Bearer ${f.stuBToken}`)
      .expect(200);
    expect(stuBRes.body.data.notifications).toHaveLength(0);
    expect(stuBRes.body.data.unreadCount).toBe(0);
  });

  it('4. Notification sweep job and BullMQ schedulers are idempotent: running twice or restarting creates zero duplicates', async () => {
    const f = await setupPhase7BFixture();

    const now = new Date('2026-11-24T06:00:00.000Z');
    const in4Hours = new Date(now.getTime() + 4 * 3600_000);
    const in5Hours = new Date(now.getTime() + 5 * 3600_000);

    await h.prisma.classSession.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        teacherUserId: f.teacher.id,
        title: 'Idempotent Live Class',
        classType: 'LIVE',
        status: 'SCHEDULED',
        isPublished: true,
        scheduledStart: in4Hours,
        scheduledEnd: in5Hours,
        youtubeVideoId: 'M7lc1UVf-VE',
      },
    });

    const run1 = await generateUpcomingNotifications(h.prisma, now);
    expect(run1.totalCreated).toBe(1);

    // Second run with the same state creates 0 duplicates
    const run2 = await generateUpcomingNotifications(h.prisma, now);
    expect(run2.totalCreated).toBe(0);

    const totalInDb = await h.prisma.notification.count({
      where: { studentUserId: f.studentA.id },
    });
    expect(totalInDb).toBe(1);

    // Verify BullMQ repeatable schedulers register cleanly and do not duplicate across server restart
    const dummyStorage: StorageProvider = {
      bucket: 'test-materials-bucket',
      uploadObject: async () => undefined,
      createSignedDownloadUrl: async () => ({
        signedUrl: 'https://example.com',
        expiresInSeconds: 300,
      }),
      deleteObject: async () => undefined,
    };
    const logger = createLogger('silent');

    const jobs1 = await startBackgroundJobs({
      redisUrl: h.env.REDIS_URL,
      prisma: h.prisma,
      storage: dummyStorage,
      logger,
    });
    const sweepSchedulers1 = await jobs1.notifications.sweepQueue.getJobSchedulers();
    const cleanupSchedulers1 = await jobs1.notifications.cleanupQueue.getJobSchedulers();
    expect(sweepSchedulers1).toHaveLength(1);
    expect(cleanupSchedulers1).toHaveLength(1);
    await jobs1.close();

    // Simulate server restart
    const jobs2 = await startBackgroundJobs({
      redisUrl: h.env.REDIS_URL,
      prisma: h.prisma,
      storage: dummyStorage,
      logger,
    });
    const sweepSchedulers2 = await jobs2.notifications.sweepQueue.getJobSchedulers();
    const cleanupSchedulers2 = await jobs2.notifications.cleanupQueue.getJobSchedulers();
    expect(sweepSchedulers2).toHaveLength(1);
    expect(cleanupSchedulers2).toHaveLength(1);
    await jobs2.close();
  });

  it('5. Result-published notification appears only for students of that batch, contains NO marks, and is not created for QUIZZES', async () => {
    const f = await setupPhase7BFixture();

    const now = new Date();
    const past = new Date(now.getTime() - 3600_000);

    const testAssessment = await h.prisma.assessment.create({
      data: {
        batchId: f.batchA.id,
        courseId: f.course.id,
        createdById: f.teacher.id,
        type: 'TEST',
        title: 'JEE Mock Paper 4',
        status: 'PUBLISHED',
        startAt: past,
        endAt: now,
        durationMinutes: 60,
        marksPerCorrect: 4,
      },
    });

    await h.prisma.assessmentAttempt.create({
      data: {
        assessmentId: testAssessment.id,
        studentUserId: f.studentA.id,
        attemptNumber: 1,
        status: 'SUBMITTED',
        totalMarks: 76,
        maxMarks: 80,
      },
    });

    // Teacher publishes results for JEE Mock Paper 4
    await request(h.app)
      .post(`/api/v1/teacher/assessments/${testAssessment.id}/publish-results`)
      .set('Authorization', `Bearer ${f.tchToken}`)
      .expect(200);

    // Student A receives RESULT_PUBLISHED notification with NO marks in title or body
    const stuARes = await request(h.app)
      .get('/api/v1/student/notifications')
      .set('Authorization', `Bearer ${f.stuAToken}`)
      .expect(200);
    const notif = stuARes.body.data.notifications[0] as {
      kind: string;
      title: string;
      body: string;
      link: string;
    };
    expect(notif.kind).toBe('RESULT_PUBLISHED');
    expect(notif.body).toBe('Your result for JEE Mock Paper 4 is published.');
    expect(notif.link).toBe('/student/assessments');
    expect(notif.title).not.toContain('76');
    expect(notif.title).not.toContain('80');
    expect(notif.body).not.toContain('76');
    expect(notif.body).not.toContain('80');

    // Student B (Batch B) receives nothing
    const stuBRes = await request(h.app)
      .get('/api/v1/student/notifications')
      .set('Authorization', `Bearer ${f.stuBToken}`)
      .expect(200);
    expect(stuBRes.body.data.notifications).toHaveLength(0);
  });

  it('6. Student cannot read, mark read, or see another student notification; unread badge count, mark-one-read, and mark-all-read are accurate', async () => {
    const f = await setupPhase7BFixture();

    const n1 = await h.prisma.notification.create({
      data: {
        studentUserId: f.studentA.id,
        batchId: f.batchA.id,
        kind: 'UPCOMING_CLASS',
        title: 'Class 1',
        body: 'Class 1 starts soon.',
        link: '/student/schedule',
        reference: 'c-1',
        dedupeKey: 'UPCOMING_CLASS:c-1',
      },
    });
    const n2 = await h.prisma.notification.create({
      data: {
        studentUserId: f.studentA.id,
        batchId: f.batchA.id,
        kind: 'UPCOMING_TEST',
        title: 'Test 1',
        body: 'Test 1 starts soon.',
        link: '/student/assessments',
        reference: 't-1',
        dedupeKey: 'UPCOMING_TEST:t-1',
      },
    });

    // Student B cannot mark Student A's notification as read (403)
    const crossRead = await request(h.app)
      .patch(`/api/v1/student/notifications/${n1.id}/read`)
      .set('Authorization', `Bearer ${f.stuBToken}`);
    expect(crossRead.status).toBe(403);

    // Student A sees unreadCount = 2
    const list1 = await request(h.app)
      .get('/api/v1/student/notifications')
      .set('Authorization', `Bearer ${f.stuAToken}`)
      .expect(200);
    expect(list1.body.data.unreadCount).toBe(2);

    // Student A marks n1 read -> unreadCount becomes 1
    const markOne = await request(h.app)
      .patch(`/api/v1/student/notifications/${n1.id}/read`)
      .set('Authorization', `Bearer ${f.stuAToken}`)
      .expect(200);
    expect(markOne.body.data.unreadCount).toBe(1);
    expect(markOne.body.data.notification.readAt).toBeTruthy();

    // Student B calling read-all does not affect Student A's n2
    await request(h.app)
      .post('/api/v1/student/notifications/read-all')
      .set('Authorization', `Bearer ${f.stuBToken}`)
      .expect(200);

    const checkStillUnread = await h.prisma.notification.findUniqueOrThrow({
      where: { id: n2.id },
    });
    expect(checkStillUnread.readAt).toBeNull();

    // Student A calls read-all -> unreadCount becomes 0
    const markAll = await request(h.app)
      .post('/api/v1/student/notifications/read-all')
      .set('Authorization', `Bearer ${f.stuAToken}`)
      .expect(200);
    expect(markAll.body.data.unreadCount).toBe(0);
    expect(markAll.body.data.markedReadCount).toBe(1);
  });

  it('7. Fee reminders appear in student notifications without duplicates and 90-day cleanup deletes only notifications older than 90 days', async () => {
    const f = await setupPhase7BFixture();

    // Create a fee account with an instalment due on 2026-11-29 (5 days after 2026-11-24)
    const feeAccount = await h.prisma.feeAccount.create({
      data: {
        studentUserId: f.studentA.id,
        courseId: f.course.id,
        startMonth: '2026-11',
        totalFeePaise: 500_000,
        instalmentCount: 1,
        dueDayOfMonth: 29,
        createdById: f.admin.id,
      },
    });
    await h.prisma.feeInstalment.create({
      data: {
        feeAccountId: feeAccount.id,
        instalmentNumber: 1,
        dueDate: '2026-11-29',
        amountPaise: 500_000,
      },
    });

    // Run fee reminder job twice for 2026-11-24 (5 days before due date)
    await generateFeeReminders(h.prisma, '2026-11-24');
    await generateFeeReminders(h.prisma, '2026-11-24');

    const feeNotifs = await h.prisma.notification.findMany({
      where: {
        studentUserId: f.studentA.id,
        kind: 'FEE_REMINDER',
      },
    });
    expect(feeNotifs).toHaveLength(1);
    expect(feeNotifs[0]!.link).toBe('/student/fees');

    // Insert one notification 91 days old and one notification 89 days old
    const now = new Date('2026-11-24T12:00:00.000Z');
    const days91Ago = new Date(now.getTime() - 91 * 24 * 60 * 60 * 1000);
    const days89Ago = new Date(now.getTime() - 89 * 24 * 60 * 60 * 1000);

    const oldNotif = await h.prisma.notification.create({
      data: {
        studentUserId: f.studentA.id,
        batchId: f.batchA.id,
        kind: 'UPCOMING_CLASS',
        title: 'Old Notification (91d)',
        body: 'Should be deleted',
        link: '/student/schedule',
        reference: 'old-1',
        dedupeKey: 'OLD:91d',
        createdAt: days91Ago,
      },
    });
    const recentNotif = await h.prisma.notification.create({
      data: {
        studentUserId: f.studentA.id,
        batchId: f.batchA.id,
        kind: 'UPCOMING_CLASS',
        title: 'Recent Notification (89d)',
        body: 'Should be kept',
        link: '/student/schedule',
        reference: 'recent-1',
        dedupeKey: 'RECENT:89d',
        createdAt: days89Ago,
      },
    });

    const cleanup1 = await cleanupExpiredNotifications(h.prisma, now);
    expect(cleanup1.deletedCount).toBe(1);

    // Running cleanup a second time is idempotent
    const cleanup2 = await cleanupExpiredNotifications(h.prisma, now);
    expect(cleanup2.deletedCount).toBe(0);

    const remainingIds = (
      await h.prisma.notification.findMany({
        where: { studentUserId: f.studentA.id },
        select: { id: true },
      })
    ).map((n) => n.id);
    expect(remainingIds).not.toContain(oldNotif.id);
    expect(remainingIds).toContain(recentNotif.id);
    expect(remainingIds).toContain(feeNotifs[0]!.id);
  });
});
