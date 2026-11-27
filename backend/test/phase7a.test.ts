import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generateDeterministicWeeklyPlan,
  getMondayOfIstWeek,
} from '../src/modules/ranker/planner.engine.js';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

describe('Phase 7A — Ranker Batch Weekly Planner, Progress Tracking, Weekly Report, Candidates & Teacher Recommendations', () => {
  let h: TestHarness;

  beforeAll(async () => {
    h = await createTestHarness();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-23T04:30:00.000Z')); // Monday 2026-11-23 10:00 IST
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

  async function setupPhase7AFixture() {
    const adminUser = await seedUser(h.prisma, {
      loginId: 'CP-ADM-7A',
      role: 'ADMIN',
      name: 'Admin 7A',
      password: 'Password123!',
    });
    const rankerTeacher = await seedUser(h.prisma, {
      loginId: 'TCH-R7A',
      role: 'TEACHER',
      name: 'Dr. Ranker Teacher',
      password: 'Password123!',
    });
    const normalTeacher = await seedUser(h.prisma, {
      loginId: 'TCH-N7A',
      role: 'TEACHER',
      name: 'Prof. Normal Teacher',
      password: 'Password123!',
    });
    const unassignedTeacher = await seedUser(h.prisma, {
      loginId: 'TCH-U7A',
      role: 'TEACHER',
      name: 'Prof. Unassigned Teacher',
      password: 'Password123!',
    });
    const manager = await seedUser(h.prisma, {
      loginId: 'MGR-7A',
      role: 'MANAGER',
      name: 'Manager 7A',
      password: 'Password123!',
    });
    const rankerStudent = await seedUser(h.prisma, {
      loginId: 'STU-R7A',
      role: 'STUDENT',
      name: 'Aarav Ranker',
      password: 'Password123!',
    });
    const normalStudent = await seedUser(h.prisma, {
      loginId: 'STU-N7A',
      role: 'STUDENT',
      name: 'Priya Normal',
      password: 'Password123!',
    });
    const zeroResultStudent = await seedUser(h.prisma, {
      loginId: 'STU-Z7A',
      role: 'STUDENT',
      name: 'Rohan ZeroResults',
      password: 'Password123!',
    });

    const subject = await h.prisma.subject.create({
      data: { name: 'Chemistry', nameNormalized: 'chemistry' },
    });
    await h.prisma.teacherProfile.createMany({
      data: [
        { userId: rankerTeacher.id, subjectId: subject.id },
        { userId: normalTeacher.id, subjectId: subject.id },
        { userId: unassignedTeacher.id, subjectId: subject.id },
      ],
    });
    const course = await h.prisma.course.create({
      data: { title: 'JEE Advanced Chemistry', subjectId: subject.id },
    });

    const rankerBatch = await h.prisma.batch.create({
      data: {
        name: 'Ranker JEE 2027',
        code: 'RNK-7A',
        codeNormalized: 'rnk-7a',
        type: 'RANKER',
        examTrack: 'JEE',
      },
    });
    const normalBatch = await h.prisma.batch.create({
      data: {
        name: 'Normal JEE 2027',
        code: 'NRM-7A',
        codeNormalized: 'nrm-7a',
        type: 'NORMAL',
        examTrack: 'JEE',
      },
    });

    await h.prisma.batchCourse.createMany({
      data: [
        { batchId: rankerBatch.id, courseId: course.id },
        { batchId: normalBatch.id, courseId: course.id },
      ],
    });

    await h.prisma.batchTeacher.createMany({
      data: [
        { batchId: rankerBatch.id, teacherUserId: rankerTeacher.id },
        { batchId: normalBatch.id, teacherUserId: normalTeacher.id },
      ],
    });

    const rankerEnrolment = await h.prisma.enrolment.create({
      data: {
        studentUserId: rankerStudent.id,
        batchId: rankerBatch.id,
        status: 'ACTIVE',
      },
    });
    await h.prisma.enrolment.createMany({
      data: [
        {
          studentUserId: normalStudent.id,
          batchId: normalBatch.id,
          status: 'ACTIVE',
        },
        {
          studentUserId: zeroResultStudent.id,
          batchId: normalBatch.id,
          status: 'ACTIVE',
        },
      ],
    });

    const adminToken = await loginAs('CP-ADM-7A');
    const rankerTchToken = await loginAs('TCH-R7A');
    const normalTchToken = await loginAs('TCH-N7A');
    const unassignedTchToken = await loginAs('TCH-U7A');
    const mgrToken = await loginAs('MGR-7A');
    const rankerStuToken = await loginAs('STU-R7A');
    const normalStuToken = await loginAs('STU-N7A');

    return {
      adminUser,
      rankerTeacher,
      normalTeacher,
      unassignedTeacher,
      manager,
      rankerStudent,
      normalStudent,
      zeroResultStudent,
      course,
      rankerBatch,
      normalBatch,
      rankerEnrolment,
      adminToken,
      rankerTchToken,
      normalTchToken,
      unassignedTchToken,
      mgrToken,
      rankerStuToken,
      normalStuToken,
    };
  }

  it('1. Non-Ranker student gets 403 on every planner endpoint; student who leaves Ranker batch loses access immediately while historical data stays viewable by Admin', async () => {
    const f = await setupPhase7AFixture();

    // Non-Ranker student denied on all planner endpoints
    const getWeeksDenied = await request(h.app)
      .get('/api/v1/student/planner/weeks')
      .set('Authorization', `Bearer ${f.normalStuToken}`);
    expect(getWeeksDenied.status).toBe(403);
    expect(getWeeksDenied.body.code).toBe('RANKER_ONLY_FEATURE');

    const postCheckInDenied = await request(h.app)
      .post('/api/v1/student/planner/check-ins')
      .set('Authorization', `Bearer ${f.normalStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 0,
        topics: [{ topicName: 'Electrochemistry', level: 'WEAK' }],
      });
    expect(postCheckInDenied.status).toBe(403);
    expect(postCheckInDenied.body.code).toBe('RANKER_ONLY_FEATURE');

    const getWeekDenied = await request(h.app)
      .get('/api/v1/student/planner/weeks/2026-11-23')
      .set('Authorization', `Bearer ${f.normalStuToken}`);
    expect(getWeekDenied.status).toBe(403);

    // Ranker student submits a check-in successfully
    const checkInRes = await request(h.app)
      .post('/api/v1/student/planner/check-ins?todayIst=2026-11-23')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 0,
        topics: [
          { topicName: 'Chemical Kinetics', level: 'WEAK' },
          { topicName: 'Thermodynamics', level: 'OK' },
        ],
      });
    expect(checkInRes.status).toBe(201);
    const taskId = checkInRes.body.data.tasks[0].id as string;

    // Non-Ranker student cannot patch a task
    const patchDenied = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${taskId}`)
      .set('Authorization', `Bearer ${f.normalStuToken}`)
      .send({ status: 'COMPLETED' });
    expect(patchDenied.status).toBe(403);

    // Now the Ranker student leaves the Ranker batch (enrolment DROPPED)
    await h.prisma.enrolment.update({
      where: { id: f.rankerEnrolment.id },
      data: { status: 'DROPPED', endDate: new Date() },
    });

    // Formerly-Ranker student immediately loses access (403)
    const afterLeaveWeeks = await request(h.app)
      .get('/api/v1/student/planner/weeks')
      .set('Authorization', `Bearer ${f.rankerStuToken}`);
    expect(afterLeaveWeeks.status).toBe(403);

    const afterLeavePatch = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${taskId}`)
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({ status: 'COMPLETED' });
    expect(afterLeavePatch.status).toBe(403);

    // Historical data is kept and remains viewable by Admin
    const adminReport = await request(h.app)
      .get(`/api/v1/ranker/students/${f.rankerStudent.id}/report?weekStartDate=2026-11-23`)
      .set('Authorization', `Bearer ${f.adminToken}`);
    expect(adminReport.status).toBe(200);
    expect(adminReport.body.data.checkIn.weekStartDate).toBe('2026-11-23');
    expect(adminReport.body.data.tasks.length).toBeGreaterThan(0);
  });

  it('2. Enforces one check-in per student per week and normalizes week boundaries to Monday-to-Sunday in IST', async () => {
    const f = await setupPhase7AFixture();

    // Verify Monday-in-IST helper across week boundary (Sunday vs Monday)
    expect(getMondayOfIstWeek('2026-11-22')).toBe('2026-11-16'); // Sunday -> previous Monday
    expect(getMondayOfIstWeek('2026-11-23')).toBe('2026-11-23'); // Monday -> same Monday
    expect(getMondayOfIstWeek('2026-11-26')).toBe('2026-11-23'); // Thursday -> Monday 2026-11-23

    // Submitting with a Wednesday date ('2026-11-25') normalizes to Monday '2026-11-23' .. Sunday '2026-11-29'
    const first = await request(h.app)
      .post('/api/v1/student/planner/check-ins')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-25',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 0,
        topics: [{ topicName: 'Ionic Equilibrium', level: 'WEAK' }],
        goalText: 'Solve 100 PYQs',
      });
    expect(first.status).toBe(201);
    expect(first.body.data.checkIn.weekStartDate).toBe('2026-11-23');
    expect(first.body.data.checkIn.weekEndDate).toBe('2026-11-29');

    // Second check-in for the same week (even if passing Friday '2026-11-27') returns 409 CHECKIN_ALREADY_EXISTS
    const second = await request(h.app)
      .post('/api/v1/student/planner/check-ins')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-27',
        monHours: 3,
        tueHours: 3,
        wedHours: 3,
        thuHours: 3,
        friHours: 3,
        satHours: 3,
        sunHours: 0,
        topics: [{ topicName: 'Electrochemistry', level: 'OK' }],
      });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('CHECKIN_ALREADY_EXISTS');
  });

  it('3. Deterministic plan generation: same input gives identical output, never exceeds daily available minutes, WEAK gets more time than STRONG, rest day gets 0 tasks, max 2 blocks/topic/day, STRONG has end-of-week revision', async () => {
    const input = {
      weekStartDate: '2026-11-23',
      dailyHours: [3, 2, 0, 3, 2, 4, 0] as [number, number, number, number, number, number, number],
      topics: [
        { id: 't-1', sortOrder: 1, topicName: 'Organic Mechanisms', level: 'WEAK' as const },
        { id: 't-2', sortOrder: 2, topicName: 'Coordination Compounds', level: 'OK' as const },
        { id: 't-3', sortOrder: 3, topicName: 'Atomic Structure', level: 'STRONG' as const },
      ],
    };

    const planA = generateDeterministicWeeklyPlan(input);
    const planB = generateDeterministicWeeklyPlan(input);

    // Same input -> exact same output
    expect(planA).toEqual(planB);
    expect(planA.length).toBeGreaterThan(0);

    // Check daily limits and rest days (Wednesday dayIndex=2 and Sunday dayIndex=6 have 0 hours)
    for (let d = 0; d < 7; d++) {
      const dayTasks = planA.filter((t) => t.dayIndex === d);
      const dayMinutes = dayTasks.reduce((sum, t) => sum + t.durationMinutes, 0);
      expect(dayMinutes).toBeLessThanOrEqual(input.dailyHours[d]! * 60);

      if (input.dailyHours[d] === 0) {
        expect(dayTasks.length).toBe(0);
      }

      // Max 2 blocks of the same topic per day
      const countsByTopic = new Map<string, number>();
      for (const t of dayTasks) {
        expect([30, 45, 60]).toContain(t.durationMinutes);
        countsByTopic.set(t.topicId, (countsByTopic.get(t.topicId) ?? 0) + 1);
      }
      for (const count of countsByTopic.values()) {
        expect(count).toBeLessThanOrEqual(2);
      }
    }

    // WEAK topic total minutes > OK topic total minutes > STRONG topic total minutes
    const weakMinutes = planA
      .filter((t) => t.topicId === 't-1')
      .reduce((s, t) => s + t.durationMinutes, 0);
    const okMinutes = planA
      .filter((t) => t.topicId === 't-2')
      .reduce((s, t) => s + t.durationMinutes, 0);
    const strongMinutes = planA
      .filter((t) => t.topicId === 't-3')
      .reduce((s, t) => s + t.durationMinutes, 0);

    expect(weakMinutes).toBeGreaterThan(okMinutes);
    expect(okMinutes).toBeGreaterThan(strongMinutes);

    // STRONG topic includes an end-of-week revision block placed on the latest active day (Saturday dayIndex=5)
    const strongRevisions = planA.filter((t) => t.topicId === 't-3' && t.isRevision);
    expect(strongRevisions.length).toBe(1);
    expect(strongRevisions[0]!.dayIndex).toBe(5);
    expect(strongRevisions[0]!.reasonText).toBe('Marked strong: end-of-week revision');
  });

  it('4. Input validation: enforces daily hours 0..16, topic count 1..30 and lengths, and stores/returns HTML as plain text', async () => {
    const f = await setupPhase7AFixture();

    // Hours > 16 rejected
    const badHours = await request(h.app)
      .post('/api/v1/student/planner/check-ins')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 17,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 2,
        topics: [{ topicName: 'Thermodynamics', level: 'WEAK' }],
      });
    expect(badHours.status).toBe(400);

    // 0 topics rejected
    const zeroTopics = await request(h.app)
      .post('/api/v1/student/planner/check-ins')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 2,
        topics: [],
      });
    expect(zeroTopics.status).toBe(400);

    // 31 topics rejected
    const tooManyTopics = await request(h.app)
      .post('/api/v1/student/planner/check-ins')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 2,
        topics: Array.from({ length: 31 }, (_, i) => ({
          topicName: `Topic ${i + 1}`,
          level: 'OK',
        })),
      });
    expect(tooManyTopics.status).toBe(400);

    // Topic name > 100 chars rejected
    const longTopic = await request(h.app)
      .post('/api/v1/student/planner/check-ins')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 2,
        topics: [{ topicName: 'X'.repeat(101), level: 'WEAK' }],
      });
    expect(longTopic.status).toBe(400);

    // HTML payload stored and returned as literal plain text
    const htmlTopic = '<script>alert("xss")</script>Aldehydes';
    const htmlGoal = '<img src=x onerror=alert(1)>Finish NCERT';
    const validRes = await request(h.app)
      .post('/api/v1/student/planner/check-ins?todayIst=2026-11-23')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 2,
        wedHours: 0,
        thuHours: 0,
        friHours: 0,
        satHours: 0,
        sunHours: 0,
        topics: [{ topicName: htmlTopic, level: 'WEAK', note: '<b>Note</b>' }],
        goalText: htmlGoal,
      });
    expect(validRes.status).toBe(201);
    expect(validRes.body.data.checkIn.goalText).toBe(htmlGoal);
    expect(validRes.body.data.topics[0].topicName).toBe(htmlTopic);
    expect(validRes.body.data.tasks[0].topicName).toBe(htmlTopic);
  });

  it('5. Task complete, skip, edit duration/topic, and reschedule to another day work, keep history timestamps, enforce 16-hour day limit, and deny teachers from editing', async () => {
    const f = await setupPhase7AFixture();

    const checkInRes = await request(h.app)
      .post('/api/v1/student/planner/check-ins?todayIst=2026-11-23')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 16,
        wedHours: 1,
        thuHours: 0,
        friHours: 0,
        satHours: 0,
        sunHours: 0,
        topics: [
          { topicName: 'Electrochemistry', level: 'WEAK' },
          { topicName: 'Solutions', level: 'OK' },
          { topicName: 'Colligative Properties', level: 'WEAK' },
          { topicName: 'Chemical Equilibrium', level: 'WEAK' },
          { topicName: 'Redox Reactions', level: 'OK' },
          { topicName: 'Solid State', level: 'OK' },
          { topicName: 'Gaseous State', level: 'OK' },
          { topicName: 'Thermochemistry', level: 'WEAK' },
        ],
      });
    expect(checkInRes.status).toBe(201);
    const tasks = checkInRes.body.data.tasks as Array<{
      id: string;
      dayIndex: number;
      durationMinutes: number;
      topicName: string;
    }>;
    const monTask = tasks.find((t) => t.dayIndex === 0)!;

    // Complete, edit duration & topic, and reschedule from Monday (0) to Thursday (3)
    const updatedRes = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${monTask.id}?todayIst=2026-11-23`)
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        status: 'COMPLETED',
        durationMinutes: 90,
        topicName: 'Electrochemistry Nernst Equation',
        dayIndex: 3,
      });
    expect(updatedRes.status).toBe(200);
    expect(updatedRes.body.data.task.status).toBe('COMPLETED');
    expect(updatedRes.body.data.task.completedAt).toBeTruthy();
    expect(updatedRes.body.data.task.durationMinutes).toBe(90);
    expect(updatedRes.body.data.task.topicName).toBe('Electrochemistry Nernst Equation');
    expect(updatedRes.body.data.task.dayIndex).toBe(3);
    expect(updatedRes.body.data.task.history.length).toBe(2);

    // Skip another task
    const wedTask = tasks.find((t) => t.dayIndex === 2)!;
    const skipRes = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${wedTask.id}?todayIst=2026-11-23`)
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({ status: 'SKIPPED' });
    expect(skipRes.status).toBe(200);
    expect(skipRes.body.data.task.status).toBe('SKIPPED');
    expect(skipRes.body.data.task.skippedAt).toBeTruthy();

    // Rescheduling wedTask onto Tuesday (dayIndex=1, which already has 16 hours = 960 min scheduled) exceeds 16h limit
    const exceedRes = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${wedTask.id}?todayIst=2026-11-23`)
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({ dayIndex: 1 });
    expect(exceedRes.status).toBe(400);
    expect(exceedRes.body.code).toBe('DAY_LIMIT_EXCEEDED');

    // Teacher cannot edit a student's plan
    const teacherEditRes = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${monTask.id}`)
      .set('Authorization', `Bearer ${f.rankerTchToken}`)
      .send({ status: 'SKIPPED' });
    expect(teacherEditRes.status).toBe(403);
  });

  it('6. Weekly report and live progress arithmetic matches tasks (planned vs completed minutes, skipped count, completion percentage)', async () => {
    const f = await setupPhase7AFixture();

    const checkInRes = await request(h.app)
      .post('/api/v1/student/planner/check-ins?todayIst=2026-11-23')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 1,
        wedHours: 0,
        thuHours: 0,
        friHours: 0,
        satHours: 0,
        sunHours: 0,
        topics: [
          { topicName: 'Topic A', level: 'OK' },
          { topicName: 'Topic B', level: 'STRONG' },
        ],
      });
    expect(checkInRes.status).toBe(201);
    const tasks = checkInRes.body.data.tasks as Array<{
      id: string;
      topicName: string;
      durationMinutes: number;
    }>;

    // Complete all Topic A tasks, skip the first Topic B task
    const topicATasks = tasks.filter((t) => t.topicName === 'Topic A');
    const topicBTasks = tasks.filter((t) => t.topicName === 'Topic B');

    for (const t of topicATasks) {
      await request(h.app)
        .patch(`/api/v1/student/planner/tasks/${t.id}`)
        .set('Authorization', `Bearer ${f.rankerStuToken}`)
        .send({ status: 'COMPLETED' })
        .expect(200);
    }
    await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${topicBTasks[0]!.id}`)
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({ status: 'SKIPPED' })
      .expect(200);

    const weekRes = await request(h.app)
      .get('/api/v1/student/planner/weeks/2026-11-23')
      .set('Authorization', `Bearer ${f.rankerStuToken}`);
    expect(weekRes.status).toBe(200);

    const { report, liveProgress } = weekRes.body.data;
    const expectedTotalPlanned = tasks.reduce((s, t) => s + t.durationMinutes, 0);
    const expectedCompleted = topicATasks.reduce((s, t) => s + t.durationMinutes, 0);
    const expectedPct = Math.round((expectedCompleted / expectedTotalPlanned) * 10000) / 100;

    expect(report.overall.plannedMinutes).toBe(expectedTotalPlanned);
    expect(report.overall.completedMinutes).toBe(expectedCompleted);
    expect(report.overall.skippedCount).toBe(1);
    expect(report.overall.completionPercentage).toBe(expectedPct);
    expect(liveProgress.overallCompletionPercentage).toBe(expectedPct);

    const repTopicA = report.perTopic.find((p: { topicName: string }) => p.topicName === 'Topic A');
    const repTopicB = report.perTopic.find((p: { topicName: string }) => p.topicName === 'Topic B');
    expect(repTopicA.completionPercentage).toBe(100);
    expect(repTopicB.completionPercentage).toBe(0);
    expect(repTopicB.skippedCount).toBe(1);
  });

  it('7. Report visibility: own Ranker student yes, assigned Ranker teacher yes, Admin yes; other student, unassigned teacher, and Manager denied (403)', async () => {
    const f = await setupPhase7AFixture();

    await request(h.app)
      .post('/api/v1/student/planner/check-ins?todayIst=2026-11-23')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-23',
        monHours: 2,
        tueHours: 2,
        wedHours: 0,
        thuHours: 0,
        friHours: 0,
        satHours: 0,
        sunHours: 0,
        topics: [{ topicName: 'Surface Chemistry', level: 'OK' }],
      })
      .expect(201);

    const url = `/api/v1/ranker/students/${f.rankerStudent.id}/report?weekStartDate=2026-11-23`;

    // 1. Own Ranker student: 200
    const selfRes = await request(h.app)
      .get(url)
      .set('Authorization', `Bearer ${f.rankerStuToken}`);
    expect(selfRes.status).toBe(200);

    // 2. Assigned Ranker teacher: 200
    const assignedTchRes = await request(h.app)
      .get(url)
      .set('Authorization', `Bearer ${f.rankerTchToken}`);
    expect(assignedTchRes.status).toBe(200);

    // 3. Admin: 200
    const adminRes = await request(h.app)
      .get(url)
      .set('Authorization', `Bearer ${f.adminToken}`);
    expect(adminRes.status).toBe(200);

    // 4. Other student: 403
    const otherStuRes = await request(h.app)
      .get(url)
      .set('Authorization', `Bearer ${f.normalStuToken}`);
    expect(otherStuRes.status).toBe(403);

    // 5. Unassigned teacher & teacher of normal batch only: 403
    const unassignedTchRes = await request(h.app)
      .get(url)
      .set('Authorization', `Bearer ${f.unassignedTchToken}`);
    expect(unassignedTchRes.status).toBe(403);

    const normalTchRes = await request(h.app)
      .get(url)
      .set('Authorization', `Bearer ${f.normalTchToken}`);
    expect(normalTchRes.status).toBe(403);

    // 6. Manager: 403
    const mgrRes = await request(h.app)
      .get(url)
      .set('Authorization', `Bearer ${f.mgrToken}`);
    expect(mgrRes.status).toBe(403);
  });

  it('8. Candidates screen: staff only, teacher sees only own batches, average uses PUBLISHED results only, no division by zero when 0 results', async () => {
    const f = await setupPhase7AFixture();

    const now = new Date();
    const past = new Date(now.getTime() - 3600_000);

    // Create 2 published assessments and 1 UNPUBLISHED assessment in normalBatch
    const pubTest1 = await h.prisma.assessment.create({
      data: {
        batchId: f.normalBatch.id,
        courseId: f.course.id,
        createdById: f.normalTeacher.id,
        type: 'TEST',
        title: 'Published Test 1',
        status: 'PUBLISHED',
        resultsPublished: true,
        resultsPublishedAt: now,
        startAt: past,
        endAt: now,
        durationMinutes: 60,
        marksPerCorrect: 4,
        negativeMarkingEnabled: false,
        negativeMarksPerWrong: 0,
      },
    });
    const pubTest2 = await h.prisma.assessment.create({
      data: {
        batchId: f.normalBatch.id,
        courseId: f.course.id,
        createdById: f.normalTeacher.id,
        type: 'TEST',
        title: 'Published Test 2',
        status: 'PUBLISHED',
        resultsPublished: true,
        resultsPublishedAt: now,
        startAt: past,
        endAt: now,
        durationMinutes: 60,
        marksPerCorrect: 4,
        negativeMarkingEnabled: false,
        negativeMarksPerWrong: 0,
      },
    });
    const unpubTest = await h.prisma.assessment.create({
      data: {
        batchId: f.normalBatch.id,
        courseId: f.course.id,
        createdById: f.normalTeacher.id,
        type: 'TEST',
        title: 'Unpublished Test 3',
        status: 'PUBLISHED',
        resultsPublished: false,
        startAt: past,
        endAt: now,
        durationMinutes: 60,
        marksPerCorrect: 4,
        negativeMarkingEnabled: false,
        negativeMarksPerWrong: 0,
      },
    });

    // normalStudent scores 80/100 on pubTest1, 90/100 on pubTest2 (avg = 85%), and 10/100 on unpubTest (ignored!)
    await h.prisma.assessmentAttempt.createMany({
      data: [
        {
          assessmentId: pubTest1.id,
          studentUserId: f.normalStudent.id,
          attemptNumber: 1,
          status: 'SUBMITTED',
          totalMarks: 80,
          maxMarks: 100,
        },
        {
          assessmentId: pubTest2.id,
          studentUserId: f.normalStudent.id,
          attemptNumber: 1,
          status: 'SUBMITTED',
          totalMarks: 90,
          maxMarks: 100,
        },
        {
          assessmentId: unpubTest.id,
          studentUserId: f.normalStudent.id,
          attemptNumber: 1,
          status: 'SUBMITTED',
          totalMarks: 10,
          maxMarks: 100,
        },
      ],
    });

    // Students and Manager get 403
    const stuDenied = await request(h.app)
      .get('/api/v1/ranker/candidates')
      .set('Authorization', `Bearer ${f.normalStuToken}`);
    expect(stuDenied.status).toBe(403);

    const mgrDenied = await request(h.app)
      .get('/api/v1/ranker/candidates')
      .set('Authorization', `Bearer ${f.mgrToken}`);
    expect(mgrDenied.status).toBe(403);

    // Teacher of normalBatch sees only normalBatch students (normalStudent & zeroResultStudent), not rankerStudent
    const tchRes = await request(h.app)
      .get('/api/v1/ranker/candidates')
      .set('Authorization', `Bearer ${f.normalTchToken}`);
    expect(tchRes.status).toBe(200);
    const tchCandidates = tchRes.body.data.candidates as Array<{
      studentUserId: string;
      averagePercentage: number;
      publishedResultCount: number;
    }>;
    expect(tchCandidates.map((c) => c.studentUserId)).toEqual([
      f.normalStudent.id,
      f.zeroResultStudent.id,
    ]);

    const priyaRow = tchCandidates.find((c) => c.studentUserId === f.normalStudent.id)!;
    expect(priyaRow.publishedResultCount).toBe(2);
    expect(priyaRow.averagePercentage).toBe(85);

    const rohanRow = tchCandidates.find((c) => c.studentUserId === f.zeroResultStudent.id)!;
    expect(rohanRow.publishedResultCount).toBe(0);
    expect(rohanRow.averagePercentage).toBe(0);

    // Teacher filtering by an unassigned batch gets 403
    const wrongBatchRes = await request(h.app)
      .get(`/api/v1/ranker/candidates?batchId=${f.rankerBatch.id}`)
      .set('Authorization', `Bearer ${f.normalTchToken}`);
    expect(wrongBatchRes.status).toBe(403);

    // Admin sees all students across all batches
    const adminRes = await request(h.app)
      .get('/api/v1/ranker/candidates')
      .set('Authorization', `Bearer ${f.adminToken}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.candidates.length).toBe(3);
  });

  it('9. Teacher recommendation: note required, teacher cannot approve, Admin approves and declines without auto-enrolment, audit entries exist', async () => {
    const f = await setupPhase7AFixture();

    // Missing/blank note rejected (400)
    const blankNote = await request(h.app)
      .post('/api/v1/teacher/ranker/recommendations')
      .set('Authorization', `Bearer ${f.normalTchToken}`)
      .send({
        studentUserId: f.normalStudent.id,
        note: '   ',
      });
    expect(blankNote.status).toBe(400);

    // Unassigned teacher cannot recommend a student outside their batches (403)
    const unassignedRec = await request(h.app)
      .post('/api/v1/teacher/ranker/recommendations')
      .set('Authorization', `Bearer ${f.unassignedTchToken}`)
      .send({
        studentUserId: f.normalStudent.id,
        note: 'Consistent top performer',
      });
    expect(unassignedRec.status).toBe(403);

    // Assigned teacher creates 2 recommendations (one for normalStudent, one for zeroResultStudent)
    const rec1Res = await request(h.app)
      .post('/api/v1/teacher/ranker/recommendations')
      .set('Authorization', `Bearer ${f.normalTchToken}`)
      .send({
        studentUserId: f.normalStudent.id,
        batchId: f.normalBatch.id,
        note: 'Scored 95% in offline mock test and solves advanced problems daily.',
      });
    expect(rec1Res.status).toBe(201);
    const rec1Id = rec1Res.body.data.recommendation.id as string;
    expect(rec1Res.body.data.recommendation.status).toBe('PENDING');

    const rec2Res = await request(h.app)
      .post('/api/v1/teacher/ranker/recommendations')
      .set('Authorization', `Bearer ${f.normalTchToken}`)
      .send({
        studentUserId: f.zeroResultStudent.id,
        batchId: f.normalBatch.id,
        note: 'Strong class participation.',
      });
    expect(rec2Res.status).toBe(201);
    const rec2Id = rec2Res.body.data.recommendation.id as string;

    // Teacher cannot approve or decline a recommendation (403)
    const tchDecideDenied = await request(h.app)
      .patch(`/api/v1/admin/ranker/recommendations/${rec1Id}/decision`)
      .set('Authorization', `Bearer ${f.normalTchToken}`)
      .send({ status: 'APPROVED' });
    expect(tchDecideDenied.status).toBe(403);

    // Student and Manager cannot view recommendations (403)
    const stuRecsDenied = await request(h.app)
      .get('/api/v1/ranker/recommendations')
      .set('Authorization', `Bearer ${f.normalStuToken}`);
    expect(stuRecsDenied.status).toBe(403);

    const mgrRecsDenied = await request(h.app)
      .get('/api/v1/ranker/recommendations')
      .set('Authorization', `Bearer ${f.mgrToken}`);
    expect(mgrRecsDenied.status).toBe(403);

    // Admin approves rec1 and declines rec2
    const approveRes = await request(h.app)
      .patch(`/api/v1/admin/ranker/recommendations/${rec1Id}/decision`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        status: 'APPROVED',
        decisionNote: 'Approved for Ranker Batch intake next Monday.',
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.recommendation.status).toBe('APPROVED');

    // Approval does NOT auto-enrol the student in the Ranker batch
    const rankerEnrolmentCount = await h.prisma.enrolment.count({
      where: {
        studentUserId: f.normalStudent.id,
        batchId: f.rankerBatch.id,
      },
    });
    expect(rankerEnrolmentCount).toBe(0);

    const declineRes = await request(h.app)
      .patch(`/api/v1/admin/ranker/recommendations/${rec2Id}/decision`)
      .set('Authorization', `Bearer ${f.adminToken}`)
      .send({
        status: 'DECLINED',
        decisionNote: 'Needs at least 3 published test results first.',
      });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.data.recommendation.status).toBe('DECLINED');

    // Teacher sees updated statuses of their own recommendations
    const tchList = await request(h.app)
      .get('/api/v1/ranker/recommendations')
      .set('Authorization', `Bearer ${f.normalTchToken}`);
    expect(tchList.status).toBe(200);
    const statuses = new Map(
      (tchList.body.data.recommendations as Array<{ id: string; status: string }>).map((r) => [
        r.id,
        r.status,
      ]),
    );
    expect(statuses.get(rec1Id)).toBe('APPROVED');
    expect(statuses.get(rec2Id)).toBe('DECLINED');

    // Verify audit log entries
    const audits = await h.prisma.auditLog.findMany({
      where: {
        action: {
          in: ['RANKER_RECOMMENDATION_CREATED', 'RANKER_RECOMMENDATION_DECIDED'],
        },
      },
    });
    expect(audits.filter((a) => a.action === 'RANKER_RECOMMENDATION_CREATED').length).toBe(2);
    expect(audits.filter((a) => a.action === 'RANKER_RECOMMENDATION_DECIDED').length).toBe(2);
  });

  it('10. CHECK 2: Mid-week check-in ignores past days (divides minutes only over today and remaining days) and forbids rescheduling a task to a past day', async () => {
    const f = await setupPhase7AFixture();

    // Week starts Monday 2026-11-23; student submits check-in on Thursday 2026-11-26 (dayIndex = 3).
    // Mon(0), Tue(1), Wed(2) have 4 hours each in input, but must be ignored (0 tasks, 0 minutes).
    // Thu(3)=2h, Fri(4)=2h, Sat(5)=2h, Sun(6)=0h -> total remaining weekly minutes = 6 * 60 = 360 min.
    const checkInRes = await request(h.app)
      .post('/api/v1/student/planner/check-ins?todayIst=2026-11-26')
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({
        weekStartDate: '2026-11-26',
        monHours: 4,
        tueHours: 4,
        wedHours: 4,
        thuHours: 2,
        friHours: 2,
        satHours: 2,
        sunHours: 0,
        topics: [
          { topicName: 'Chemical Kinetics', level: 'WEAK' },
          { topicName: 'Thermodynamics', level: 'OK' },
        ],
      });
    expect(checkInRes.status).toBe(201);
    const tasks = checkInRes.body.data.tasks as Array<{
      id: string;
      dayIndex: number;
      dateIst: string;
      durationMinutes: number;
    }>;
    expect(tasks.length).toBeGreaterThan(0);

    // No task scheduled on Monday(0), Tuesday(1), or Wednesday(2)
    expect(tasks.filter((t) => t.dayIndex < 3)).toHaveLength(0);
    // Total scheduled minutes equals the 360 minutes from Thu+Fri+Sat only
    expect(tasks.reduce((sum, t) => sum + t.durationMinutes, 0)).toBe(360);

    // Student cannot reschedule a Thursday/Friday task to a past day (Monday dayIndex=0 or Wednesday dayIndex=2)
    const thuTask = tasks.find((t) => t.dayIndex === 3)!;
    const pastReschedule = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${thuTask.id}?todayIst=2026-11-26`)
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({ dayIndex: 1 });
    expect(pastReschedule.status).toBe(400);
    expect(pastReschedule.body.code).toBe('PAST_DAY_RESCHEDULE_NOT_ALLOWED');

    // Rescheduling to a future day (Sunday dayIndex=6) is allowed
    const futureReschedule = await request(h.app)
      .patch(`/api/v1/student/planner/tasks/${thuTask.id}?todayIst=2026-11-26`)
      .set('Authorization', `Bearer ${f.rankerStuToken}`)
      .send({ dayIndex: 6 });
    expect(futureReschedule.status).toBe(200);
    expect(futureReschedule.body.data.task.dayIndex).toBe(6);
  });

  it('11. CHECK 3: A student cannot read ranker recommendations on any endpoint (403), and a teacher can see only the recommendations they created themselves', async () => {
    const f = await setupPhase7AFixture();

    // Assign rankerTeacher to normalBatch as well so two different teachers can recommend students
    await h.prisma.batchTeacher.create({
      data: {
        batchId: f.normalBatch.id,
        teacherUserId: f.rankerTeacher.id,
      },
    });

    // normalTeacher creates a recommendation
    const recNormalTch = await request(h.app)
      .post('/api/v1/teacher/ranker/recommendations')
      .set('Authorization', `Bearer ${f.normalTchToken}`)
      .send({
        studentUserId: f.normalStudent.id,
        batchId: f.normalBatch.id,
        note: 'Recommended by Prof. Normal Teacher',
      })
      .expect(201);

    // rankerTeacher creates a recommendation
    const recRankerTch = await request(h.app)
      .post('/api/v1/teacher/ranker/recommendations')
      .set('Authorization', `Bearer ${f.rankerTchToken}`)
      .send({
        studentUserId: f.zeroResultStudent.id,
        batchId: f.normalBatch.id,
        note: 'Recommended by Dr. Ranker Teacher',
      })
      .expect(201);

    // Both normalStudent and rankerStudent are denied (403) on every recommendation/candidate endpoint
    for (const token of [f.normalStuToken, f.rankerStuToken]) {
      const listDenied = await request(h.app)
        .get('/api/v1/ranker/recommendations')
        .set('Authorization', `Bearer ${token}`);
      expect(listDenied.status).toBe(403);

      const candDenied = await request(h.app)
        .get('/api/v1/ranker/candidates')
        .set('Authorization', `Bearer ${token}`);
      expect(candDenied.status).toBe(403);

      const createDenied = await request(h.app)
        .post('/api/v1/teacher/ranker/recommendations')
        .set('Authorization', `Bearer ${token}`)
        .send({ studentUserId: f.normalStudent.id, note: 'Self recommendation' });
      expect(createDenied.status).toBe(403);

      const decideDenied = await request(h.app)
        .patch(`/api/v1/admin/ranker/recommendations/${recNormalTch.body.data.recommendation.id}/decision`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'APPROVED' });
      expect(decideDenied.status).toBe(403);
    }

    // normalTeacher sees ONLY their own recommendation (both on /ranker/recommendations and embedded in /ranker/candidates)
    const normalTchRecs = await request(h.app)
      .get('/api/v1/ranker/recommendations')
      .set('Authorization', `Bearer ${f.normalTchToken}`)
      .expect(200);
    expect(normalTchRecs.body.data.recommendations).toHaveLength(1);
    expect(normalTchRecs.body.data.recommendations[0].id).toBe(
      recNormalTch.body.data.recommendation.id,
    );

    const normalTchCands = await request(h.app)
      .get('/api/v1/ranker/candidates')
      .set('Authorization', `Bearer ${f.normalTchToken}`)
      .expect(200);
    const zeroStudentInNormalTchView = (
      normalTchCands.body.data.candidates as Array<{
        studentUserId: string;
        recommendations: Array<{ id: string }>;
      }>
    ).find((c) => c.studentUserId === f.zeroResultStudent.id)!;
    expect(zeroStudentInNormalTchView.recommendations).toHaveLength(0);

    // rankerTeacher sees ONLY their own recommendation
    const rankerTchRecs = await request(h.app)
      .get('/api/v1/ranker/recommendations')
      .set('Authorization', `Bearer ${f.rankerTchToken}`)
      .expect(200);
    expect(rankerTchRecs.body.data.recommendations).toHaveLength(1);
    expect(rankerTchRecs.body.data.recommendations[0].id).toBe(
      recRankerTch.body.data.recommendation.id,
    );
  });
});
