import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SIGNED_URL_EXPIRES_IN_SECONDS } from '../src/lib/file-validation.js';
import { SupabaseStorageClient, type StorageProvider } from '../src/lib/supabase-storage.js';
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

/** In-memory StorageProvider used for fast deterministic tests; real Supabase is tested in Test 5. */
class MemoryStorageProvider implements StorageProvider {
  public readonly bucket = 'test-materials-bucket';
  public readonly objects = new Map<string, { body: Buffer; mimeType: string }>();
  public readonly operationLog: string[] = [];
  public failNextUpload = false;

  async uploadObject(path: string, body: Buffer, mimeType: string): Promise<void> {
    this.operationLog.push(`upload:${path}`);
    if (this.failNextUpload) {
      this.failNextUpload = false;
      throw new Error('Simulated Supabase upload failure');
    }
    this.objects.set(path, { body: Buffer.from(body), mimeType });
  }

  async deleteObject(path: string): Promise<void> {
    this.operationLog.push(`delete:${path}`);
    this.objects.delete(path);
  }

  async createSignedDownloadUrl(
    path: string,
    expiresInSeconds = SIGNED_URL_EXPIRES_IN_SECONDS,
    downloadFileName?: string,
  ): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    const q = downloadFileName ? `&download=${encodeURIComponent(downloadFileName)}` : '';
    return {
      signedUrl: `https://storage.example.test/object/sign/${this.bucket}/${path}?token=signed-test-token&exp=${expiresInSeconds}${q}`,
      expiresInSeconds,
    };
  }
}

describe('Phase 3 — Class Schedule (IST & Conflicts), Notes/Materials (Supabase Storage) & Recorded Lecture Records', () => {
  let h: TestHarness;
  let memStorage: MemoryStorageProvider;

  beforeAll(async () => {
    memStorage = new MemoryStorageProvider();
    h = await createTestHarness({}, memStorage);
  });

  beforeEach(async () => {
    memStorage.objects.clear();
    memStorage.operationLog.length = 0;
    memStorage.failNextUpload = false;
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

  async function seedAcademicFixture() {
    await seedUser(h.prisma, { role: 'ADMIN', loginId: 'ADM-P3', password: 'Strong#Pass1' });
    const admToken = await loginAs('ADM-P3');

    const sub = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ name: 'Chemistry' });
    const subjectId: string = sub.body.data.id;

    const courseA = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course A — Physical Chemistry', subjectId });
    const courseB = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${admToken}`)
      .send({ title: 'Course B — Organic Chemistry', subjectId });

    const teacherA = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-P3A',
        name: 'Teacher A',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });
    const teacherB = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'TCH-P3B',
        name: 'Teacher B',
        initialPassword: 'Strong#Pass1',
        subjectId,
      });

    const batchA = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Batch A',
        code: 'P3-BA',
        courseIds: [courseA.body.data.id],
        teacherIds: [teacherA.body.data.id],
      });
    const batchB = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        name: 'Batch B',
        code: 'P3-BB',
        courseIds: [courseB.body.data.id],
        teacherIds: [teacherB.body.data.id],
      });

    const studentA = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-P3A',
        name: 'Student A',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchA.body.data.id],
      });
    const studentB = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${admToken}`)
      .send({
        loginId: 'STU-P3B',
        name: 'Student B',
        initialPassword: 'Strong#Pass1',
        batchIds: [batchB.body.data.id],
      });

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    const tchAToken = await loginAs('TCH-P3A');
    const tchBToken = await loginAs('TCH-P3B');
    const stuAToken = await loginAs('STU-P3A');
    const stuBToken = await loginAs('STU-P3B');

    return {
      admToken,
      tchAToken,
      tchBToken,
      stuAToken,
      stuBToken,
      subjectId,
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

  it('1. Class scheduling (D-12, D-13, D-17): LIVE extracts 11-char YouTube ID & rejects non-YouTube URLs; OFFLINE forbids YouTube links; end > start enforced; draft vs published visibility for enrolled students; IST timezone day boundary', async () => {
    const fx = await seedAcademicFixture();

    // End <= Start rejected
    const badRange = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Bad Range Class',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-20T10:00',
        scheduledEnd: '2026-11-20T09:00',
        isPublished: true,
      });
    expect(badRange.status).toBe(400);

    // LIVE class with invalid / non-YouTube URL rejected
    for (const badUrl of [
      'https://vimeo.com/123456789',
      'javascript:alert(1)',
      'https://evil-youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=too-short',
    ]) {
      const res = await request(h.app)
        .post('/api/v1/teacher/classes')
        .set('Authorization', `Bearer ${fx.tchAToken}`)
        .send({
          title: 'Invalid YouTube Class',
          batchId: fx.batchAId,
          courseId: fx.courseAId,
          classType: 'LIVE',
          scheduledStart: '2026-11-20T10:00',
          scheduledEnd: '2026-11-20T11:00',
          youtubeUrl: badUrl,
          isPublished: true,
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_YOUTUBE_LINK');
    }

    // OFFLINE class with YouTube URL rejected (D-17)
    const offlineWithLink = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Offline Class With Link',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-20T10:00',
        scheduledEnd: '2026-11-20T11:00',
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
        isPublished: true,
      });
    expect(offlineWithLink.status).toBe(400);

    // Teacher A schedules a DRAFT LIVE class on Batch A (23:30 IST = 18:00 UTC, testing IST midnight edge)
    const draftLive = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Electrochemistry Live 01',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-20T23:00',
        scheduledEnd: '2026-11-20T23:55',
        youtubeUrl: 'https://www.youtube.com/live/dQw4w9WgXcQ?si=abcdef',
        isPublished: false,
      });
    expect(draftLive.status).toBe(201);
    // Stores ONLY the 11-char video ID in DB
    expect(draftLive.body.data.youtubeVideoId).toBe('dQw4w9WgXcQ');
    expect(draftLive.body.data.scheduledStart).toBe('2026-11-20T17:30:00.000Z');
    const classId: string = draftLive.body.data.id;

    // Student A cannot see draft class (D-13)
    const stuBeforePub = await request(h.app)
      .get('/api/v1/student/schedule')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuBeforePub.body.data).toHaveLength(0);

    // Teacher A publishes the class
    const published = await request(h.app)
      .patch(`/api/v1/teacher/classes/${classId}`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({ isPublished: true });
    expect(published.status).toBe(200);
    expect(published.body.data.isPublished).toBe(true);

    // Student A now sees the published class; Student B (enrolled in Batch B) does NOT
    const stuAAfterPub = await request(h.app)
      .get('/api/v1/student/schedule')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuAAfterPub.body.data).toHaveLength(1);
    expect(stuAAfterPub.body.data[0].id).toBe(classId);

    const stuBAfterPub = await request(h.app)
      .get('/api/v1/student/schedule')
      .set('Authorization', `Bearer ${fx.stuBToken}`);
    expect(stuBAfterPub.body.data).toHaveLength(0);

    // Teacher A trying to schedule a class on unassigned Batch B -> 403
    const wrongBatchSchedule = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Unauthorized Batch Class',
        batchId: fx.batchBId,
        courseId: fx.courseBId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-21T10:00',
        scheduledEnd: '2026-11-21T11:00',
        isPublished: true,
      });
    expect(wrongBatchSchedule.status).toBe(403);
  });

  it('2. Scheduling conflict detection & Admin override (D-38): overlapping batch or teacher classes are blocked (409 SCHEDULE_CONFLICT); Teacher cannot override; Admin can override only with a mandatory reason and is audit-logged', async () => {
    const fx = await seedAcademicFixture();

    // Also assign Teacher A to Batch B and link Course A to Batch B so we can test teacher conflicts across two batches
    await request(h.app)
      .post(`/api/v1/admin/batches/${fx.batchBId}/teachers`)
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({ teacherUserId: fx.teacherAId });

    // 1. Schedule base class in Batch A with Teacher A from 10:00 to 11:00 IST
    const base = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Base Class 10-11',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-22T10:00',
        scheduledEnd: '2026-11-22T11:00',
        isPublished: true,
      });
    expect(base.status).toBe(201);

    // 2. Teacher A tries to schedule an overlapping class (10:30 to 11:30 IST) in Batch B -> 409 SCHEDULE_CONFLICT (teacher conflict)
    const tchConflict = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Overlapping Teacher Class',
        batchId: fx.batchBId,
        courseId: fx.courseBId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-22T10:30',
        scheduledEnd: '2026-11-22T11:30',
        isPublished: true,
      });
    expect(tchConflict.status).toBe(409);
    expect(tchConflict.body.code).toBe('SCHEDULE_CONFLICT');

    // 3. Teacher A tries to pass overrideConflicts=true -> rejected by strict schema (400)
    const tchOverrideAttempt = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Teacher Override Attempt',
        batchId: fx.batchBId,
        courseId: fx.courseBId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-22T10:30',
        scheduledEnd: '2026-11-22T11:30',
        isPublished: true,
        overrideConflicts: true,
        overrideReason: 'Try override',
      });
    expect(tchOverrideAttempt.status).toBe(400);

    // 4. Admin tries to schedule overlapping class without overrideConflicts -> 409 SCHEDULE_CONFLICT
    const admNoOverride = await request(h.app)
      .post('/api/v1/admin/classes')
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({
        title: 'Admin No Override',
        batchId: fx.batchBId,
        courseId: fx.courseBId,
        teacherUserId: fx.teacherAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-22T10:30',
        scheduledEnd: '2026-11-22T11:30',
        isPublished: true,
      });
    expect(admNoOverride.status).toBe(409);

    // 5. Admin sets overrideConflicts=true but omits overrideReason -> 400 VALIDATION_ERROR
    const admMissingReason = await request(h.app)
      .post('/api/v1/admin/classes')
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({
        title: 'Admin Missing Reason',
        batchId: fx.batchBId,
        courseId: fx.courseBId,
        teacherUserId: fx.teacherAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-22T10:30',
        scheduledEnd: '2026-11-22T11:30',
        isPublished: true,
        overrideConflicts: true,
      });
    expect(admMissingReason.status).toBe(400);

    // 6. Admin sets overrideConflicts=true WITH overrideReason -> 201 and audit-logged
    const admOverrideOk = await request(h.app)
      .post('/api/v1/admin/classes')
      .set('Authorization', `Bearer ${fx.admToken}`)
      .send({
        title: 'Combined Joint Doubt Session',
        batchId: fx.batchBId,
        courseId: fx.courseBId,
        teacherUserId: fx.teacherAId,
        classType: 'OFFLINE',
        scheduledStart: '2026-11-22T10:30',
        scheduledEnd: '2026-11-22T11:30',
        isPublished: true,
        overrideConflicts: true,
        overrideReason: 'Joint doubt session across Batch A and Batch B in Main Hall',
      });
    expect(admOverrideOk.status).toBe(201);
    expect(admOverrideOk.body.data.conflictOverrideReason).toBe(
      'Joint doubt session across Batch A and Batch B in Main Hall',
    );

    const overrideAudit = await h.prisma.auditLog.findFirst({
      where: {
        action: 'CLASS_CONFLICT_OVERRIDDEN',
        entityId: admOverrideOk.body.data.id,
      },
    });
    expect(overrideAudit).not.toBeNull();
    expect(overrideAudit?.reason).toBe('Joint doubt session across Batch A and Batch B in Main Hall');
  });

  it('3. Study material upload & content validation (D-21, D-23, D-41): validates real magic bytes (rejects .exe/.html disguised as .pdf), enforces teacher scope, replaces file without version history & audits, and scopes signed download links (5 min TTL)', async () => {
    const fx = await seedAcademicFixture();

    const validPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF', 'utf8');
    const fakePdfHtmlBuffer = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');

    // 1. Disguised HTML/script file uploaded with .pdf filename and application/pdf Content-Type -> 400 INVALID_FILE_TYPE
    const forgedUpload = await request(h.app)
      .post('/api/v1/teacher/materials')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .field('title', 'Forged Notes')
      .field('batchId', fx.batchAId)
      .field('courseId', fx.courseAId)
      .field('isPublished', 'true')
      .attach('file', fakePdfHtmlBuffer, { filename: 'forged.pdf', contentType: 'application/pdf' });
    expect(forgedUpload.status).toBe(400);
    expect(forgedUpload.body.code).toBe('INVALID_FILE_TYPE');

    // 2. Teacher A trying to upload to unassigned Batch B -> 403
    const unassignedUpload = await request(h.app)
      .post('/api/v1/teacher/materials')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .field('title', 'Wrong Batch Notes')
      .field('batchId', fx.batchBId)
      .field('courseId', fx.courseBId)
      .field('isPublished', 'true')
      .attach('file', validPdfBuffer, { filename: 'notes.pdf', contentType: 'application/pdf' });
    expect(unassignedUpload.status).toBe(403);

    // 3. Teacher A uploads valid PDF to assigned Batch A (initially unpublished)
    const uploaded = await request(h.app)
      .post('/api/v1/teacher/materials')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .field('title', 'Chapter 1 Notes')
      .field('batchId', fx.batchAId)
      .field('courseId', fx.courseAId)
      .field('isPublished', 'false')
      .attach('file', validPdfBuffer, { filename: 'chapter1.pdf', contentType: 'application/pdf' });
    expect(uploaded.status).toBe(201);
    const materialId: string = uploaded.body.data.id;
    expect(uploaded.body.data.mimeType).toBe('application/pdf');
    expect(memStorage.objects.size).toBe(1);

    // 4. Student A cannot see or download unpublished material (403)
    const stuListUnpub = await request(h.app)
      .get('/api/v1/student/materials')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuListUnpub.body.data).toHaveLength(0);

    const stuAccessUnpub = await request(h.app)
      .get(`/api/v1/files/${materialId}/access`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuAccessUnpub.status).toBe(403);

    // 5. Teacher A replaces the file with a valid PNG image and publishes it (D-41: old object deleted, audited)
    const validPngBuffer = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('PNG-BODY-DATA', 'utf8'),
    ]);
    const replaced = await request(h.app)
      .post(`/api/v1/teacher/materials/${materialId}/replace-file`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .field('isPublished', 'true')
      .attach('file', validPngBuffer, { filename: 'diagram.png', contentType: 'image/png' });
    expect(replaced.status).toBe(200);
    expect(replaced.body.data.originalName).toBe('diagram.png');
    expect(replaced.body.data.mimeType).toBe('image/png');
    expect(replaced.body.data.isPublished).toBe(true);
    // Old object was removed, only new object remains
    expect(memStorage.objects.size).toBe(1);

    const replaceAudit = await h.prisma.auditLog.findFirst({
      where: { action: 'MATERIAL_REPLACED', entityId: materialId },
    });
    expect(replaceAudit).not.toBeNull();

    // 6. Student A (enrolled in Batch A) gets a 5-minute (300 s) signed download link
    const stuAccessPub = await request(h.app)
      .get(`/api/v1/files/${materialId}/access`)
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuAccessPub.status).toBe(200);
    expect(stuAccessPub.body.data.expiresInSeconds).toBe(300);
    expect(stuAccessPub.body.data.signedUrl).toContain('exp=300');

    // 7. Student B (enrolled in Batch B) and Teacher B (assigned to Batch B) are DENIED (403)
    const stuBDenied = await request(h.app)
      .get(`/api/v1/files/${materialId}/access`)
      .set('Authorization', `Bearer ${fx.stuBToken}`);
    expect(stuBDenied.status).toBe(403);

    const tchBDenied = await request(h.app)
      .get(`/api/v1/files/${materialId}/access`)
      .set('Authorization', `Bearer ${fx.tchBToken}`);
    expect(tchBDenied.status).toBe(403);
  });

  it('4. Recorded lecture records (D-12): validates YouTube links, stores 11-char video ID only, enforces teacher batch scope and student published + active enrolment visibility', async () => {
    const fx = await seedAcademicFixture();

    // Reject non-YouTube URL
    const badLec = await request(h.app)
      .post('/api/v1/teacher/lectures')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Bad Link Lecture',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        youtubeUrl: 'https://example.com/video.mp4',
      });
    expect(badLec.status).toBe(400);
    expect(badLec.body.code).toBe('INVALID_YOUTUBE_LINK');

    // Teacher A creates a recorded lecture on Batch A
    const created = await request(h.app)
      .post('/api/v1/teacher/lectures')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Thermodynamics Lecture 01 Replay',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        youtubeUrl: 'https://youtu.be/9bZkp7q19f0?t=12',
        durationMinutes: 55,
        isPublished: true,
      });
    expect(created.status).toBe(201);
    expect(created.body.data.youtubeVideoId).toBe('9bZkp7q19f0');

    // Student A sees it; Student B does not
    const stuALecs = await request(h.app)
      .get('/api/v1/student/lectures')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuALecs.body.data).toHaveLength(1);
    expect(stuALecs.body.data[0].youtubeVideoId).toBe('9bZkp7q19f0');

    const stuBLecs = await request(h.app)
      .get('/api/v1/student/lectures')
      .set('Authorization', `Bearer ${fx.stuBToken}`);
    expect(stuBLecs.body.data).toHaveLength(0);

    // Teacher B cannot update or delete Teacher A's Batch A lecture (403)
    const tchBUpdate = await request(h.app)
      .patch(`/api/v1/teacher/lectures/${created.body.data.id}`)
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({ title: 'Hacked Title' });
    expect(tchBUpdate.status).toBe(403);
  });

  it('5. Live Supabase Storage integration test: real upload, 5-minute signed download, unauthenticated public URL denial, and permission-denied check against SUPABASE_BUCKET_MATERIALS', async () => {
    const dotEnv = readRootDotEnv();
    const supabaseUrl = process.env.SUPABASE_URL ?? dotEnv.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? dotEnv.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseBucket = process.env.SUPABASE_BUCKET_MATERIALS ?? dotEnv.SUPABASE_BUCKET_MATERIALS;

    expect(supabaseUrl).toBeTruthy();
    expect(supabaseKey).toBeTruthy();
    expect(supabaseBucket).toBeTruthy();

    const realStorage = new SupabaseStorageClient({
      url: supabaseUrl!,
      serviceRoleKey: supabaseKey!,
      bucket: supabaseBucket!,
    });
    const liveHarness = await createTestHarness(
      {
        SUPABASE_URL: supabaseUrl,
        SUPABASE_SERVICE_ROLE_KEY: supabaseKey,
        SUPABASE_BUCKET_MATERIALS: supabaseBucket,
      },
      realStorage,
    );

    try {
      await liveHarness.resetState();
      await seedUser(liveHarness.prisma, { role: 'ADMIN', loginId: 'ADM-SB', password: 'Strong#Pass1' });
      const admLogin = await request(liveHarness.app)
        .post('/api/v1/auth/login')
        .send({ loginId: 'ADM-SB', password: 'Strong#Pass1' });
      const admToken: string = admLogin.body.data.accessToken;

      const sub = await request(liveHarness.app)
        .post('/api/v1/admin/subjects')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ name: 'Chemistry' });

      const course = await request(liveHarness.app)
        .post('/api/v1/admin/courses')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ title: 'Live Supabase Course', subjectId: sub.body.data.id });

      const batchA = await request(liveHarness.app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ name: 'Supabase Batch A', code: 'SB-A', courseIds: [course.body.data.id] });

      const batchB = await request(liveHarness.app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${admToken}`)
        .send({ name: 'Supabase Batch B', code: 'SB-B' });

      await request(liveHarness.app)
        .post('/api/v1/admin/students')
        .set('Authorization', `Bearer ${admToken}`)
        .send({
          loginId: 'STU-SB-A',
          name: 'Enrolled Student',
          initialPassword: 'Strong#Pass1',
          batchIds: [batchA.body.data.id],
        });

      await request(liveHarness.app)
        .post('/api/v1/admin/students')
        .set('Authorization', `Bearer ${admToken}`)
        .send({
          loginId: 'STU-SB-B',
          name: 'Other Batch Student',
          initialPassword: 'Strong#Pass1',
          batchIds: [batchB.body.data.id],
        });

      await liveHarness.prisma.user.updateMany({ data: { mustChangePassword: false } });

      const stuALogin = await request(liveHarness.app)
        .post('/api/v1/auth/login')
        .send({ loginId: 'STU-SB-A', password: 'Strong#Pass1' });
      const stuBLogin = await request(liveHarness.app)
        .post('/api/v1/auth/login')
        .send({ loginId: 'STU-SB-B', password: 'Strong#Pass1' });

      const pdfBytes = Buffer.from(
        '%PDF-1.4\n% CoachingOS Phase 3 Live Supabase Verification\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF',
        'utf8',
      );

      // 1. Real upload to private Supabase bucket through the backend API
      const uploadRes = await request(liveHarness.app)
        .post('/api/v1/admin/materials')
        .set('Authorization', `Bearer ${admToken}`)
        .field('title', 'Live Supabase Notes PDF')
        .field('batchId', batchA.body.data.id)
        .field('courseId', course.body.data.id)
        .field('isPublished', 'true')
        .attach('file', pdfBytes, { filename: 'supabase-notes.pdf', contentType: 'application/pdf' });

      expect(uploadRes.status).toBe(201);
      const materialId: string = uploadRes.body.data.id;

      const dbMaterial = await liveHarness.prisma.studyMaterial.findUniqueOrThrow({
        where: { id: materialId },
      });
      expect(dbMaterial.bucket).toBe(supabaseBucket);

      // 2. Direct public bucket URL without a signed token MUST be denied (bucket is private)
      const publicUrl = `${supabaseUrl!.replace(/\/+$/, '')}/storage/v1/object/public/${encodeURIComponent(supabaseBucket!)}/${dbMaterial.storagePath}`;
      const pubFetch = await fetch(publicUrl);
      expect(pubFetch.ok).toBe(false);

      // 3. Unauthorized student (Student B in Batch B) requesting signed link -> 403 FORBIDDEN
      const deniedRes = await request(liveHarness.app)
        .get(`/api/v1/files/${materialId}/access`)
        .set('Authorization', `Bearer ${stuBLogin.body.data.accessToken}`);
      expect(deniedRes.status).toBe(403);

      // 4. Authorized student (Student A in Batch A) gets a 5-minute signed link and downloads the exact bytes from Supabase
      const accessRes = await request(liveHarness.app)
        .get(`/api/v1/files/${materialId}/access`)
        .set('Authorization', `Bearer ${stuALogin.body.data.accessToken}`);
      expect(accessRes.status).toBe(200);
      expect(accessRes.body.data.expiresInSeconds).toBe(300);

      const signedDownloadRes = await fetch(accessRes.body.data.signedUrl);
      expect(signedDownloadRes.status).toBe(200);
      const downloadedBuf = Buffer.from(await signedDownloadRes.arrayBuffer());
      expect(downloadedBuf.equals(pdfBytes)).toBe(true);

      // 5. Cleanup object via DELETE endpoint
      const delRes = await request(liveHarness.app)
        .delete(`/api/v1/admin/materials/${materialId}`)
        .set('Authorization', `Bearer ${admToken}`);
      expect(delRes.status).toBe(200);
    } finally {
      await liveHarness.cleanup();
    }
  });

  it('6. Phase 3 gap checks: LIVE class without link rejected; >25 MB file rejected (413); draft lecture invisible to students; teacher cannot manage another teacher batch materials (403)', async () => {
    const fx = await seedAcademicFixture();

    // LIVE class without YouTube link rejected
    const liveNoLink = await request(h.app)
      .post('/api/v1/teacher/classes')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Live Without Link',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        classType: 'LIVE',
        scheduledStart: '2026-11-21T10:00',
        scheduledEnd: '2026-11-21T11:00',
        isPublished: true,
      });
    expect(liveNoLink.status).toBe(400);
    expect(liveNoLink.body.code).toBe('INVALID_YOUTUBE_LINK');

    // File over 25 MB rejected with 413 PAYLOAD_TOO_LARGE
    const oversizedPdf = Buffer.alloc(25 * 1024 * 1024 + 1024, 0x20);
    Buffer.from('%PDF-1.4\n', 'utf8').copy(oversizedPdf, 0);
    const over25Res = await request(h.app)
      .post('/api/v1/teacher/materials')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .field('title', 'Too Large Notes')
      .field('batchId', fx.batchAId)
      .field('courseId', fx.courseAId)
      .field('isPublished', 'true')
      .attach('file', oversizedPdf, { filename: 'huge.pdf', contentType: 'application/pdf' });
    expect(over25Res.status).toBe(413);
    expect(over25Res.body.code).toBe('FILE_TOO_LARGE');

    // Draft recorded lecture is invisible to students
    const draftLec = await request(h.app)
      .post('/api/v1/teacher/lectures')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .send({
        title: 'Draft Lecture Hidden',
        batchId: fx.batchAId,
        courseId: fx.courseAId,
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
        isPublished: false,
      });
    expect(draftLec.status).toBe(201);

    const stuLecs = await request(h.app)
      .get('/api/v1/student/lectures')
      .set('Authorization', `Bearer ${fx.stuAToken}`);
    expect(stuLecs.status).toBe(200);
    expect(stuLecs.body.data).toHaveLength(0);

    // Teacher A uploads a material in Batch A; Teacher B cannot edit, replace-file, or delete it (403)
    const validPdf = Buffer.from('%PDF-1.4\n% Teacher A notes\n%%EOF', 'utf8');
    const matRes = await request(h.app)
      .post('/api/v1/teacher/materials')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .field('title', 'Batch A Protected Material')
      .field('batchId', fx.batchAId)
      .field('courseId', fx.courseAId)
      .field('isPublished', 'true')
      .attach('file', validPdf, { filename: 'protected.pdf', contentType: 'application/pdf' });
    expect(matRes.status).toBe(201);
    const matId: string = matRes.body.data.id;

    const tchBEdit = await request(h.app)
      .patch(`/api/v1/teacher/materials/${matId}`)
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .send({ title: 'Tampered Title' });
    expect(tchBEdit.status).toBe(403);

    const tchBReplace = await request(h.app)
      .post(`/api/v1/teacher/materials/${matId}/replace-file`)
      .set('Authorization', `Bearer ${fx.tchBToken}`)
      .attach('file', validPdf, { filename: 'evil.pdf', contentType: 'application/pdf' });
    expect(tchBReplace.status).toBe(403);

    const tchBDelete = await request(h.app)
      .delete(`/api/v1/teacher/materials/${matId}`)
      .set('Authorization', `Bearer ${fx.tchBToken}`);
    expect(tchBDelete.status).toBe(403);
  });

  it('7. Replace-file order & failure safety (FIX 3): new file uploaded first -> DB updated -> old file deleted; if new upload fails, old file & DB stay untouched', async () => {
    const fx = await seedAcademicFixture();

    const oldPdf = Buffer.from('%PDF-1.4\n% Original v1 PDF\n%%EOF', 'utf8');
    const created = await request(h.app)
      .post('/api/v1/teacher/materials')
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .field('title', 'Replaceable Notes')
      .field('batchId', fx.batchAId)
      .field('courseId', fx.courseAId)
      .field('isPublished', 'true')
      .attach('file', oldPdf, { filename: 'v1.pdf', contentType: 'application/pdf' });
    expect(created.status).toBe(201);
    const materialId: string = created.body.data.id;

    const beforeRow = await h.prisma.studyMaterial.findUniqueOrThrow({ where: { id: materialId } });
    const oldPath = beforeRow.storagePath;
    expect(memStorage.objects.has(oldPath)).toBe(true);

    // Part A: Simulated failure during new file upload -> old file & DB record stay completely untouched
    memStorage.operationLog.length = 0;
    memStorage.failNextUpload = true;
    const newPdf = Buffer.from('%PDF-1.4\n% Replacement v2 PDF\n%%EOF', 'utf8');
    const failedReplace = await request(h.app)
      .post(`/api/v1/teacher/materials/${materialId}/replace-file`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .attach('file', newPdf, { filename: 'v2.pdf', contentType: 'application/pdf' });
    expect(failedReplace.status).toBeGreaterThanOrEqual(500);

    const afterFailRow = await h.prisma.studyMaterial.findUniqueOrThrow({ where: { id: materialId } });
    expect(afterFailRow.storagePath).toBe(oldPath);
    expect(afterFailRow.originalName).toBe('v1.pdf');
    expect(memStorage.objects.has(oldPath)).toBe(true);
    expect(memStorage.objects.get(oldPath)!.body.equals(oldPdf)).toBe(true);
    expect(memStorage.operationLog.filter((op) => op.startsWith('delete:'))).toHaveLength(0);

    // Part B: Successful replacement -> upload new first, then update DB, then delete old
    memStorage.operationLog.length = 0;
    const okReplace = await request(h.app)
      .post(`/api/v1/teacher/materials/${materialId}/replace-file`)
      .set('Authorization', `Bearer ${fx.tchAToken}`)
      .attach('file', newPdf, { filename: 'v2.pdf', contentType: 'application/pdf' });
    expect(okReplace.status).toBe(200);

    const afterOkRow = await h.prisma.studyMaterial.findUniqueOrThrow({ where: { id: materialId } });
    const newPath = afterOkRow.storagePath;
    expect(newPath).not.toBe(oldPath);
    expect(afterOkRow.originalName).toBe('v2.pdf');
    expect(memStorage.operationLog).toEqual([`upload:${newPath}`, `delete:${oldPath}`]);
    expect(memStorage.objects.has(oldPath)).toBe(false);
    expect(memStorage.objects.has(newPath)).toBe(true);
  });
});
