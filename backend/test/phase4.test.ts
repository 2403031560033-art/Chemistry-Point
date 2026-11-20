import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

describe('Phase 4 — YouTube Live Classes, Join Records & Published Recordings (D-14, D-15, D-16)', () => {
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

  async function seedFixture() {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-P4', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-P4');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const courseA = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course A — Electrochemistry', subjectId });
    const courseB = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course B — Thermodynamics', subjectId });

    const teacherA = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-P4A',
        name: 'Teacher A',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });
    const teacherB = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-P4B',
        name: 'Teacher B',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });

    const batchA = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Batch A',
        code: 'P4-BA',
        courseIds: [courseA.body.data.id],
        teacherIds: [teacherA.body.data.id],
      });
    const batchB = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Batch B',
        code: 'P4-BB',
        courseIds: [courseB.body.data.id],
        teacherIds: [teacherB.body.data.id],
      });

    const studentA = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-P4A',
        name: 'Student A',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchA.body.data.id],
      });
    const studentB = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-P4B',
        name: 'Student B',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchB.body.data.id],
      });

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    const tchAToken = await loginAs('TCH-P4A');
    const tchBToken = await loginAs('TCH-P4B');
    const stuAToken = await loginAs('STU-P4A');
    const stuBToken = await loginAs('STU-P4B');

    return {
      admToken,
      tchAToken,
      tchBToken,
      stuAToken,
      stuBToken,
      courseAId: courseA.body.data.id as string,
      courseBId: courseB.body.data.id as string,
      batchAId: batchA.body.data.id as string,
      batchBId: batchB.body.data.id as string,
      teacherAId: teacherA.body.data.id as string,
      teacherBId: teacherB.body.data.id as string,
      studentAId: studentA.body.data.id as string,
      studentBId: studentB.body.data.id as string,
    };
  }

  it('1. Player & link safety (D-12, D-14): rejects invalid links; hides embedUrl/videoId while SCHEDULED; exposes youtube-nocookie.com embedUrl (autoplay=0) only while LIVE; never exposes raw youtubeUrl to students', async () => {
    const fx = await seedFixture();

    // Non-YouTube links rejected
    const bad = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Bad Link Live',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-22T10:00',
        scheduledEnd: '2026-11-22T11:00',
        youtubeUrl: 'https://vimeo.com/99999999',
        isPublished: true,
      });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('INVALID_YOUTUBE_LINK');

    // Teacher A creates a published SCHEDULED LIVE class
    const cls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Electrochemistry Live 01',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-22T10:00',
        scheduledEnd: '2026-11-22T11:00',
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
        isPublished: true,
      });
    expect(cls.status).toBe(201);
    const classId: string = cls.body.data.id;

    // While SCHEDULED, Student A sees the class in schedule, but embedUrl/youtubeUrl/youtubeVideoId are null and canJoin is false
    const schedBefore = await request(h.app)
      .get('/api/v1/student/schedule')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(schedBefore.status).toBe(200);
    expect(schedBefore.body.data).toHaveLength(1);
    expect(schedBefore.body.data[0].canJoin).toBe(false);
    expect(schedBefore.body.data[0].embedUrl).toBeNull();
    expect(schedBefore.body.data[0].youtubeUrl).toBeNull();
    expect(schedBefore.body.data[0].youtubeVideoId).toBeNull();

    // Player endpoint rejects while SCHEDULED
    const playerBefore = await request(h.app)
      .get(`/api/v1/student/classes/${classId}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerBefore.status).toBe(400);
    expect(playerBefore.body.code).toBe('CLASS_NOT_LIVE');

    // Teacher A marks class LIVE
    const goLive = await request(h.app)
      .patch(`/api/v1/teacher/classes/${classId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });
    expect(goLive.status).toBe(200);
    expect(goLive.body.data.status).toBe('LIVE');

    // Now Student A gets youtube-nocookie.com embedUrl with autoplay=0 and never raw youtubeUrl
    const schedLive = await request(h.app)
      .get('/api/v1/student/schedule')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(schedLive.body.data[0].canJoin).toBe(true);
    expect(schedLive.body.data[0].embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
    );
    expect(schedLive.body.data[0].youtubeUrl).toBeNull();

    const playerLive = await request(h.app)
      .get(`/api/v1/student/classes/${classId}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerLive.status).toBe(200);
    expect(playerLive.body.data.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
    );
  });

  it('2. Class status state machine & permissions (D-16): forward-only transitions; no going backwards; OFFLINE cannot go LIVE; unassigned teacher denied (403); Admin ending LIVE class requires reason and audits', async () => {
    const fx = await seedFixture();

    const liveCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Status Machine Live Class',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-23T10:00',
        scheduledEnd: '2026-11-23T11:00',
        youtubeUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
        isPublished: true,
      });
    const liveId: string = liveCls.body.data.id;

    // Unassigned Teacher B cannot change status (403)
    const tchBDenied = await request(h.app)
      .patch(`/api/v1/teacher/classes/${liveId}/status`)
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({ status: 'LIVE' });
    expect(tchBDenied.status).toBe(403);

    // Cannot jump SCHEDULED -> COMPLETED for LIVE class
    const jumpCompleted = await request(h.app)
      .patch(`/api/v1/teacher/classes/${liveId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'COMPLETED' });
    expect(jumpCompleted.status).toBe(400);
    expect(jumpCompleted.body.code).toBe('INVALID_STATUS_TRANSITION');

    // SCHEDULED -> LIVE allowed
    const toLive = await request(h.app)
      .patch(`/api/v1/teacher/classes/${liveId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });
    expect(toLive.status).toBe(200);

    // Backwards LIVE -> SCHEDULED rejected (both /status and generic PATCH)
    const backToSched = await request(h.app)
      .patch(`/api/v1/teacher/classes/${liveId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'SCHEDULED' });
    expect(backToSched.status).toBe(400);
    expect(backToSched.body.code).toBe('INVALID_STATUS_TRANSITION');

    const backViaPatch = await request(h.app)
      .patch(`/api/v1/admin/classes/${liveId}`)
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({ status: 'SCHEDULED' });
    expect(backViaPatch.status).toBe(400);
    expect(backViaPatch.body.code).toBe('INVALID_STATUS_TRANSITION');

    // Admin ending a LIVE class a teacher forgot to end WITHOUT a reason -> 400
    const adminEndNoReason = await request(h.app)
      .patch(`/api/v1/admin/classes/${liveId}/status`)
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({ status: 'COMPLETED' });
    expect(adminEndNoReason.status).toBe(400);

    // Admin ending a LIVE class WITH a reason -> 200 and audit-logged
    const adminEndOk = await request(h.app)
      .patch(`/api/v1/admin/classes/${liveId}/status`)
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({ status: 'COMPLETED', reason: 'Teacher forgot to end stream after class finished' });
    expect(adminEndOk.status).toBe(200);
    expect(adminEndOk.body.data.status).toBe('COMPLETED');
    expect(adminEndOk.body.data.statusChangeReason).toBe(
      'Teacher forgot to end stream after class finished',
    );

    const statusAudit = await h.prisma.auditLog.findFirst({
      where: { action: 'CLASS_STATUS_CHANGED', entityId: liveId, reason: 'Teacher forgot to end stream after class finished' },
    });
    expect(statusAudit).not.toBeNull();

    // COMPLETED is terminal: cannot go back to LIVE or CANCELLED
    const completedToLive = await request(h.app)
      .patch(`/api/v1/admin/classes/${liveId}/status`)
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({ status: 'LIVE' });
    expect(completedToLive.status).toBe(400);
    expect(completedToLive.body.code).toBe('INVALID_STATUS_TRANSITION');

    // OFFLINE class cannot go LIVE
    const offlineCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Offline Classroom Session',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-23T12:00',
        scheduledEnd: '2026-11-23T13:00',
        isPublished: true,
      });
    const offlineToLive = await request(h.app)
      .patch(`/api/v1/teacher/classes/${offlineCls.body.data.id}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });
    expect(offlineToLive.status).toBe(400);
    expect(offlineToLive.body.code).toBe('INVALID_STATUS_TRANSITION');
  });

  it('3. Student Join records (D-15): Join works only while LIVE; duplicate Join creates ONE record keeping FIRST join time; OFFLINE has no Join; unpublished & other-batch students denied (403); teacher scope on join list', async () => {
    const fx = await seedFixture();

    // Draft (unpublished) LIVE class
    const draftLive = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Unpublished Live Class',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-24T09:00',
        scheduledEnd: '2026-11-24T10:00',
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
        isPublished: false,
      });
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${draftLive.body.data.id}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });

    const joinDraft = await request(h.app)
      .post(`/api/v1/student/classes/${draftLive.body.data.id}/join`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(joinDraft.status).toBe(403);

    // Published OFFLINE class -> Join rejected with OFFLINE_CLASS_NO_JOIN
    const offlineCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Physical Lab Session',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-24T11:00',
        scheduledEnd: '2026-11-24T12:00',
        isPublished: true,
      });
    const joinOffline = await request(h.app)
      .post(`/api/v1/student/classes/${offlineCls.body.data.id}/join`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(joinOffline.status).toBe(400);
    expect(joinOffline.body.code).toBe('OFFLINE_CLASS_NO_JOIN');

    // Published LIVE class -> Join rejected while SCHEDULED
    const liveCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Kinetics Live Session',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-24T14:00',
        scheduledEnd: '2026-11-24T15:00',
        youtubeUrl: 'https://youtu.be/9bZkp7q19f0',
        isPublished: true,
      });
    const classId: string = liveCls.body.data.id;

    const joinScheduled = await request(h.app)
      .post(`/api/v1/student/classes/${classId}/join`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(joinScheduled.status).toBe(400);
    expect(joinScheduled.body.code).toBe('CLASS_NOT_LIVE');

    // Transition to LIVE
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${classId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });

    // Student B (not in Batch A) is DENIED (403)
    const joinOtherBatch = await request(h.app)
      .post(`/api/v1/student/classes/${classId}/join`)
      .set('Authorization', `Bearer ${fx.stuBToken}`);
    expect(joinOtherBatch.status).toBe(403);

    // Student A joins -> creates 1 record and returns youtube-nocookie.com embedUrl
    const join1 = await request(h.app)
      .post(`/api/v1/student/classes/${classId}/join`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(join1.status).toBe(200);
    expect(join1.body.data.join.alreadyJoined).toBe(false);
    expect(join1.body.data.player.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/9bZkp7q19f0?autoplay=0&rel=0&modestbranding=1',
    );
    const firstJoinedAt: string = join1.body.data.join.joinedAt;

    // Repeat Join click by Student A -> still 1 DB record, keeps the exact FIRST joinedAt
    const join2 = await request(h.app)
      .post(`/api/v1/student/classes/${classId}/join`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(join2.status).toBe(200);
    expect(join2.body.data.join.alreadyJoined).toBe(true);
    expect(join2.body.data.join.joinedAt).toBe(firstJoinedAt);

    const dbJoinCount = await h.prisma.classJoin.count({ where: { classId } });
    expect(dbJoinCount).toBe(1);

    // Teacher A (assigned) sees join list; Teacher B (unassigned) gets 403
    const tchAJoins = await request(h.app)
      .get(`/api/v1/teacher/classes/${classId}/joins`)
      .set('Authorization', `Bearer ${fx.tchAToken}`);
    expect(tchAJoins.status).toBe(200);
    expect(tchAJoins.body.data.totalJoins).toBe(1);
    expect(tchAJoins.body.data.joins[0].loginId).toBe('STU-P4A');

    const tchBJoins = await request(h.app)
      .get(`/api/v1/teacher/classes/${classId}/joins`)
      .set('Authorization', `Bearer ${fx.tchBToken}`);
    expect(tchBJoins.status).toBe(403);

    // End class -> Join rejected after COMPLETED
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${classId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'COMPLETED' });

    const joinCompleted = await request(h.app)
      .post(`/api/v1/student/classes/${classId}/join`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(joinCompleted.status).toBe(400);
    expect(joinCompleted.body.code).toBe('CLASS_NOT_LIVE');
  });

  it('4. Publish class recording as RecordedLecture (D-14): uses stored YouTube video ID; teacher scope enforced; recording visible only to right batch with youtube-nocookie.com embedUrl and no raw youtubeUrl', async () => {
    const fx = await seedFixture();

    const liveCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Organic Synthesis Live',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-25T10:00',
        scheduledEnd: '2026-11-25T11:30',
        youtubeUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        isPublished: true,
      });
    const classId: string = liveCls.body.data.id;

    // Teacher A transitions SCHEDULED -> LIVE -> COMPLETED
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${classId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${classId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'COMPLETED' });

    // Unassigned Teacher B cannot publish recording (403)
    const tchBDenied = await request(h.app)
      .post(`/api/v1/teacher/classes/${classId}/publish-recording`)
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({});
    expect(tchBDenied.status).toBe(403);

    // Assigned Teacher A publishes recording -> creates RecordedLecture with same video ID
    const pub = await request(h.app)
      .post(`/api/v1/teacher/classes/${classId}/publish-recording`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ title: 'Organic Synthesis Full Recording' });
    expect(pub.status).toBe(201);
    expect(pub.body.data.youtubeVideoId).toBe('aqz-KE-bpKQ');
    expect(pub.body.data.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=0&rel=0&modestbranding=1',
    );

    // Student A (Batch A) sees the recording with youtube-nocookie.com embedUrl and youtubeUrl=null
    const stuALecs = await request(h.app)
      .get('/api/v1/student/lectures')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuALecs.status).toBe(200);
    expect(stuALecs.body.data).toHaveLength(1);
    expect(stuALecs.body.data[0].title).toBe('Organic Synthesis Full Recording');
    expect(stuALecs.body.data[0].embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=0&rel=0&modestbranding=1',
    );
    expect(stuALecs.body.data[0].youtubeUrl).toBeNull();

    // Student B (Batch B) does NOT see Batch A's recording
    const stuBLecs = await request(h.app)
      .get('/api/v1/student/lectures')
      .set('Authorization', `Bearer ${fx.stuBToken}`);
    expect(stuBLecs.status).toBe(200);
    expect(stuBLecs.body.data).toHaveLength(0);
  });

  it('5. GET /student/classes/:id/player access matrix (D-14): refuses SCHEDULED, CANCELLED, unpublished LIVE, other-batch student (403), and COMPLETED without recording; allows LIVE and COMPLETED with published recording', async () => {
    const fx = await seedFixture();

    // A) Unpublished LIVE class -> hidden from schedule & refused on /player (403)
    const draftCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Draft Live Player Test',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-26T09:00',
        scheduledEnd: '2026-11-26T10:00',
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
        isPublished: false,
      });
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${draftCls.body.data.id}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });

    const schedDraft = await request(h.app)
      .get('/api/v1/student/schedule')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(schedDraft.body.data).toHaveLength(0);

    const playerDraft = await request(h.app)
      .get(`/api/v1/student/classes/${draftCls.body.data.id}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerDraft.status).toBe(403);

    // B) Published CANCELLED class -> refused on /player (400 CLASS_NOT_LIVE)
    const cancelCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Cancelled Live Player Test',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-26T11:00',
        scheduledEnd: '2026-11-26T12:00',
        youtubeUrl: 'https://youtu.be/M7lc1UVf-VE',
        isPublished: true,
      });
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${cancelCls.body.data.id}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'CANCELLED' });

    const playerCancelled = await request(h.app)
      .get(`/api/v1/student/classes/${cancelCls.body.data.id}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerCancelled.status).toBe(400);
    expect(playerCancelled.body.code).toBe('CLASS_NOT_LIVE');

    // C) Published class lifecycle: SCHEDULED (refused) -> LIVE (allowed for Batch A, 403 for Batch B) -> COMPLETED without recording (refused) -> COMPLETED with published recording (allowed for Batch A, 403 for Batch B)
    const mainCls = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Lifecycle Player Test',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-26T14:00',
        scheduledEnd: '2026-11-26T15:00',
        youtubeUrl: 'https://youtu.be/9bZkp7q19f0',
        isPublished: true,
      });
    const mainId: string = mainCls.body.data.id;

    // SCHEDULED -> refused
    const playerScheduled = await request(h.app)
      .get(`/api/v1/student/classes/${mainId}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerScheduled.status).toBe(400);
    expect(playerScheduled.body.code).toBe('CLASS_NOT_LIVE');

    // LIVE -> allowed for Student A; 403 for Student B (other batch)
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${mainId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'LIVE' });

    const playerLiveA = await request(h.app)
      .get(`/api/v1/student/classes/${mainId}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerLiveA.status).toBe(200);
    expect(playerLiveA.body.data.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/9bZkp7q19f0?autoplay=0&rel=0&modestbranding=1',
    );

    const playerLiveB = await request(h.app)
      .get(`/api/v1/student/classes/${mainId}/player`)
      .set('Authorization', `Bearer ${fx.stuBToken}`);
    expect(playerLiveB.status).toBe(403);

    // COMPLETED without published recording -> refused (400 CLASS_NOT_LIVE)
    await request(h.app)
      .patch(`/api/v1/teacher/classes/${mainId}/status`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ status: 'COMPLETED' });

    const playerCompNoRec = await request(h.app)
      .get(`/api/v1/student/classes/${mainId}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerCompNoRec.status).toBe(400);
    expect(playerCompNoRec.body.code).toBe('CLASS_NOT_LIVE');

    // Publish recording -> COMPLETED with published recording allowed for Student A, still 403 for Student B
    const pubRec = await request(h.app)
      .post(`/api/v1/teacher/classes/${mainId}/publish-recording`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({});
    expect(pubRec.status).toBe(201);

    const playerCompWithRecA = await request(h.app)
      .get(`/api/v1/student/classes/${mainId}/player`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(playerCompWithRecA.status).toBe(200);
    expect(playerCompWithRecA.body.data.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/9bZkp7q19f0?autoplay=0&rel=0&modestbranding=1',
    );

    const playerCompWithRecB = await request(h.app)
      .get(`/api/v1/student/classes/${mainId}/player`)
      .set('Authorization', `Bearer ${fx.stuBToken}`);
    expect(playerCompWithRecB.status).toBe(403);
  });
});
