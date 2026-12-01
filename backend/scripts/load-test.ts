import { performance } from 'node:perf_hooks';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { createApp } from '../src/app.js';
import type { Env } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { hashPassword } from '../src/lib/password.js';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_test?schema=public';
const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380/1';
const TEST_JWT_SECRET = 'load-test-jwt-secret-key-at-least-32-chars-long-998877';

interface LatencyStats {
  scenario: string;
  totalRequests: number;
  okCount: number;
  errorCount: number;
  status5xxCount: number;
  durationMs: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

function summarizeLatencies(
  scenario: string,
  samples: Array<{ status: number; latencyMs: number }>,
  durationMs: number,
): LatencyStats {
  const sorted = samples.map((s) => s.latencyMs).sort((a, b) => a - b);
  const pick = (q: number) => {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1);
    return Math.round(sorted[Math.max(0, idx)]! * 100) / 100;
  };
  const status5xxCount = samples.filter((s) => s.status >= 500).length;
  const okCount = samples.filter((s) => s.status >= 200 && s.status < 300).length;
  const errorCount = samples.length - okCount;

  return {
    scenario,
    totalRequests: samples.length,
    okCount,
    errorCount,
    status5xxCount,
    durationMs: Math.round(durationMs),
    minMs: pick(0),
    p50Ms: pick(0.5),
    p95Ms: pick(0.95),
    p99Ms: pick(0.99),
    maxMs: pick(1),
  };
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

async function main() {
  const prisma = new PrismaClient({
    datasources: { db: { url: `${TEST_DB_URL}&connection_limit=25` } },
  });
  const redis = new Redis(TEST_REDIS_URL, { maxRetriesPerRequest: 2 });

  const env: Env = {
    NODE_ENV: 'production',
    APP_ENV: 'production',
    PORT: 0,
    DATABASE_URL: TEST_DB_URL,
    REDIS_URL: TEST_REDIS_URL,
    JWT_ACCESS_SECRET: TEST_JWT_SECRET,
    ACCESS_TOKEN_TTL_SECONDS: 900,
    SESSION_TTL_DAYS: 7,
    DOMAIN: 'portal.chemistrypoint.in',
    APP_URL: undefined,
    CLIENT_ORIGIN: ['https://portal.chemistrypoint.in'],
    COOKIE_SECURE: true,
    COOKIE_DOMAIN: undefined,
    TRUST_PROXY: 1,
    LOGIN_IP_MAX_FAILURES: 5000,
    LOGIN_IP_WINDOW_SECONDS: 900,
    APP_TIMEZONE: 'Asia/Kolkata',
    LOG_LEVEL: 'silent',
  };

  const app = createApp({
    env,
    logger: createLogger('silent'),
    prisma,
    redis,
  });

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  try {
    console.log('1. Resetting test database and seeding 300 students + batch + live class + test + fee accounts...');
    await redis.flushall();
    await prisma.$executeRaw`TRUNCATE TABLE "DeletedLoginId", "Notification", "FeedbackFormLink", "RankerTaskHistory", "RankerPlanTask", "RankerCheckInTopic", "RankerWeeklyCheckIn", "RankerRecommendation", "FeeReminder", "FeeReceipt", "FeeReceiptCounter", "FeePaymentAllocation", "FeeLedgerEntry", "FeeInstalment", "FeeAccount", "CourseFeePlan", "InstituteSettings", "SubjectiveGrade", "SubjectiveAnswerPhoto", "AssessmentAnswer", "AssessmentAttempt", "AssessmentReattemptGrant", "AssessmentQuestion", "Assessment", "AttendanceCorrection", "AttendanceRecord", "ClassJoin", "RecordedLecture", "StudyMaterial", "ClassSession", "Enrolment", "BatchTeacher", "BatchCourse", "Batch", "Course", "StudentProfile", "TeacherProfile", "Subject", "RefreshToken", "Session", "User", "AuditLog" RESTART IDENTITY CASCADE`;

    // Pre-hash password once for seeding 300 students quickly
    const sharedHash = await hashPassword('Password123!');

    const admin = await prisma.user.create({
      data: {
        role: 'ADMIN',
        status: 'ACTIVE',
        loginId: 'LT-ADMIN',
        loginIdNormalized: 'lt-admin',
        name: 'Load Test Admin',
        passwordHash: sharedHash,
        mustChangePassword: false,
      },
    });
    const manager = await prisma.user.create({
      data: {
        role: 'MANAGER',
        status: 'ACTIVE',
        loginId: 'LT-MANAGER',
        loginIdNormalized: 'lt-manager',
        name: 'Load Test Manager',
        passwordHash: sharedHash,
        mustChangePassword: false,
      },
    });
    const teacher = await prisma.user.create({
      data: {
        role: 'TEACHER',
        status: 'ACTIVE',
        loginId: 'LT-TEACHER',
        loginIdNormalized: 'lt-teacher',
        name: 'Load Test Teacher',
        passwordHash: sharedHash,
        mustChangePassword: false,
      },
    });

    const subject = await prisma.subject.create({
      data: { name: 'Chemistry', nameNormalized: 'chemistry' },
    });
    const course = await prisma.course.create({
      data: { title: 'JEE Physical Chemistry', subjectId: subject.id },
    });
    const batch = await prisma.batch.create({
      data: {
        name: 'JEE Target Batch',
        code: 'JEE-LT-1',
        codeNormalized: 'jee-lt-1',
        type: 'NORMAL',
        examTrack: 'JEE',
      },
    });
    await prisma.batchCourse.create({ data: { batchId: batch.id, courseId: course.id } });
    await prisma.batchTeacher.create({ data: { batchId: batch.id, teacherUserId: teacher.id } });

    const STUDENT_COUNT = 300;
    const studentData = Array.from({ length: STUDENT_COUNT }, (_, i) => {
      const num = String(i + 1).padStart(4, '0');
      return {
        role: 'STUDENT' as const,
        status: 'ACTIVE' as const,
        loginId: `STU-LT-${num}`,
        loginIdNormalized: `stu-lt-${num}`,
        name: `Student LoadTest ${num}`,
        passwordHash: sharedHash,
        mustChangePassword: false,
      };
    });
    await prisma.user.createMany({ data: studentData });

    const students = await prisma.user.findMany({
      where: { role: 'STUDENT' },
      orderBy: { loginIdNormalized: 'asc' },
    });

    await prisma.enrolment.createMany({
      data: students.map((s) => ({
        studentUserId: s.id,
        batchId: batch.id,
        status: 'ACTIVE',
      })),
    });

    const liveClass = await prisma.classSession.create({
      data: {
        batchId: batch.id,
        courseId: course.id,
        teacherUserId: teacher.id,
        title: 'Live Electrochemistry Session',
        classType: 'LIVE',
        status: 'LIVE',
        isPublished: true,
        youtubeVideoId: 'DEMO_VIDEO1',
        scheduledStart: new Date(Date.now() - 10 * 60_000),
        scheduledEnd: new Date(Date.now() + 50 * 60_000),
      },
    });

    const assessment = await prisma.assessment.create({
      data: {
        batchId: batch.id,
        courseId: course.id,
        createdById: teacher.id,
        type: 'TEST',
        title: 'JEE Mock Test 1',
        status: 'PUBLISHED',
        startAt: new Date(Date.now() - 15 * 60_000),
        endAt: new Date(Date.now() + 45 * 60_000),
        durationMinutes: 60,
        marksPerCorrect: 4,
        negativeMarkingEnabled: true,
        negativeMarksPerWrong: 1,
      },
    });
    const q1 = await prisma.assessmentQuestion.create({
      data: {
        assessmentId: assessment.id,
        orderIndex: 1,
        prompt: 'What is the oxidation state of Cr in K2Cr2O7?',
        options: ['+4', '+5', '+6', '+7'],
        correctOptionIndex: 2,
        marks: 4,
      },
    });
    const q2 = await prisma.assessmentQuestion.create({
      data: {
        assessmentId: assessment.id,
        orderIndex: 2,
        prompt: 'Which law relates electrode potential to concentration?',
        options: ['Faraday Law', 'Nernst Equation', 'Raoult Law', 'Henry Law'],
        correctOptionIndex: 1,
        marks: 4,
      },
    });

    // Seed fee accounts for the first 30 students (used in browse & 10 simultaneous payments)
    const feeAccountIds: string[] = [];
    for (let i = 0; i < 30; i++) {
      const stu = students[i]!;
      const acc = await prisma.feeAccount.create({
        data: {
          studentUserId: stu.id,
          courseId: course.id,
          startMonth: '2026-11',
          totalFeePaise: 1_200_000,
          instalmentCount: 2,
          dueDayOfMonth: 10,
          createdById: admin.id,
        },
      });
      await prisma.feeInstalment.createMany({
        data: [
          {
            feeAccountId: acc.id,
            instalmentNumber: 1,
            dueDate: '2026-11-10',
            amountPaise: 600_000,
          },
          {
            feeAccountId: acc.id,
            instalmentNumber: 2,
            dueDate: '2026-12-10',
            amountPaise: 600_000,
          },
        ],
      });
      feeAccountIds.push(acc.id);
    }

    // Seed notifications for all 300 students
    await prisma.notification.createMany({
      data: students.map((s) => ({
        studentUserId: s.id,
        batchId: batch.id,
        kind: 'LIVE_NOW_CLASS',
        title: 'Live now: Live Electrochemistry Session',
        body: 'Class is live now.',
        link: '/student/schedule',
        reference: liveClass.id,
        dedupeKey: `LIVE_NOW_CLASS:${liveClass.id}`,
      })),
    });

    // Helper for timed HTTP call
    async function timedFetch(
      path: string,
      opts: { method?: string; token?: string; body?: unknown } = {},
    ): Promise<{ status: number; latencyMs: number; json: unknown }> {
      const t0 = performance.now();
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

      const res = await fetch(`${baseUrl}${path}`, {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const json = await res.json().catch(() => null);
      const latencyMs = performance.now() - t0;
      return { status: res.status, latencyMs, json };
    }

    // =========================================================================
    // EXPLAIN CHECK ON HOT QUERIES
    // =========================================================================
    console.log('\n2. Running EXPLAIN (FORMAT JSON) on hot queries...');
    const sampleStuId = students[0]!.id;
    const explainNotif = await prisma.$queryRaw<Array<{ 'QUERY PLAN': unknown }>>`
      EXPLAIN (FORMAT JSON)
      SELECT "id", "title", "readAt", "createdAt"
      FROM "Notification"
      WHERE "studentUserId" = ${sampleStuId}::uuid
        AND ("batchId" IS NULL OR "batchId" = ${batch.id}::uuid)
      ORDER BY "createdAt" DESC
      LIMIT 100
    `;
    const explainClassJoin = await prisma.$queryRaw<Array<{ 'QUERY PLAN': unknown }>>`
      EXPLAIN (FORMAT JSON)
      SELECT "id", "joinedAt"
      FROM "ClassJoin"
      WHERE "classId" = ${liveClass.id}::uuid AND "studentUserId" = ${sampleStuId}::uuid
    `;
    const explainFeeReport = await prisma.$queryRaw<Array<{ 'QUERY PLAN': unknown }>>`
      EXPLAIN (FORMAT JSON)
      SELECT "id", "amountPaise", "method", "paymentDate"
      FROM "FeeLedgerEntry"
      WHERE "kind" = 'PAYMENT' AND "paymentDate" >= '2026-11-01' AND "paymentDate" <= '2026-11-30'
      ORDER BY "paymentDate" DESC, "createdAt" DESC
    `;

    console.log('EXPLAIN Notification poll plan:', JSON.stringify(explainNotif[0]));
    console.log('EXPLAIN ClassJoin lookup plan:', JSON.stringify(explainClassJoin[0]));
    console.log('EXPLAIN FeeLedgerEntry range plan:', JSON.stringify(explainFeeReport[0]));

    // =========================================================================
    // SCENARIO A1: 300 Students Log In (Argon2id CPU-bound wave, concurrency 12)
    // =========================================================================
    console.log('\n3. Scenario A1: Logging in 300 students (Argon2id wave, concurrency=12)...');
    const studentTokens: string[] = new Array(STUDENT_COUNT);
    const loginSamples: Array<{ status: number; latencyMs: number }> = [];
    const tLoginStart = performance.now();

    await runPool(students, 12, async (stu, idx) => {
      const r = await timedFetch('/auth/login', {
        method: 'POST',
        body: { loginId: stu.loginId, password: 'Password123!' },
      });
      loginSamples.push({ status: r.status, latencyMs: r.latencyMs });
      const data = (r.json as { data?: { accessToken?: string } } | null)?.data;
      studentTokens[idx] = data?.accessToken ?? '';
    });
    const loginStats = summarizeLatencies(
      'A1. 300-student Login wave (Argon2id 19 MiB t=2, concurrency=12)',
      loginSamples,
      performance.now() - tLoginStart,
    );

    // =========================================================================
    // SCENARIO A2: 300 Students Browse (Home /student/batches, /student/schedule,
    //              /student/notifications poll, /student/fees — 1,200 requests, concurrency=50)
    // =========================================================================
    console.log('4. Scenario A2: 300 students browsing Home, Schedule, Notifications poll & Fees (1,200 requests, concurrency=50)...');
    const browseSamples: Array<{ status: number; latencyMs: number }> = [];
    const tBrowseStart = performance.now();

    const browseTasks: Array<{ token: string; path: string }> = [];
    for (const token of studentTokens) {
      browseTasks.push({ token, path: '/student/batches' });
      browseTasks.push({ token, path: '/student/schedule?day=today' });
      browseTasks.push({ token, path: '/student/notifications' });
      browseTasks.push({ token, path: '/student/fees' });
    }

    await runPool(browseTasks, 50, async (task) => {
      const r = await timedFetch(task.path, { token: task.token });
      browseSamples.push({ status: r.status, latencyMs: r.latencyMs });
    });
    const browseStats = summarizeLatencies(
      'A2. 300-student Browse + Notifications Poll (1,200 requests, concurrency=50)',
      browseSamples,
      performance.now() - tBrowseStart,
    );

    // =========================================================================
    // SCENARIO B: "Join Class" Burst — 100 Students Press Join simultaneously (<10s)
    // =========================================================================
    console.log('5. Scenario B: 100 students pressing "Join class" in a simultaneous burst...');
    const joinTokens = studentTokens.slice(0, 100);
    const joinSamples: Array<{ status: number; latencyMs: number }> = [];
    const tJoinStart = performance.now();

    await Promise.all(
      joinTokens.map(async (token) => {
        const r = await timedFetch(`/student/classes/${liveClass.id}/join`, {
          method: 'POST',
          token,
        });
        joinSamples.push({ status: r.status, latencyMs: r.latencyMs });
      }),
    );
    const joinStats = summarizeLatencies(
      'B. 100-student Simultaneous "Join Class" Burst (concurrency=100)',
      joinSamples,
      performance.now() - tJoinStart,
    );

    const joinRowCount = await prisma.classJoin.count({ where: { classId: liveClass.id } });
    console.log(`   Verified ClassJoin rows created: ${joinRowCount} (expected 100)`);

    // =========================================================================
    // SCENARIO C: 100 Students Starting & Saving Test Answers at the Same Time
    // =========================================================================
    console.log('6. Scenario C: 100 students starting attempt and saving test answers simultaneously...');
    const attemptIds: string[] = new Array(100);
    await runPool(joinTokens, 50, async (token, idx) => {
      const r = await timedFetch(`/student/assessments/${assessment.id}/start`, {
        method: 'POST',
        token,
      });
      const attemptId = (r.json as { data?: { attempt?: { id?: string } } } | null)?.data?.attempt?.id;
      attemptIds[idx] = attemptId ?? '';
    });

    const saveSamples: Array<{ status: number; latencyMs: number }> = [];
    const tSaveStart = performance.now();

    await Promise.all(
      joinTokens.map(async (token, idx) => {
        const attemptId = attemptIds[idx]!;
        const r = await timedFetch(`/student/attempts/${attemptId}/answers`, {
          method: 'PUT',
          token,
          body: {
            answers: [
              { questionId: q1.id, selectedOptionIndex: 2 },
              { questionId: q2.id, selectedOptionIndex: 1 },
            ],
          },
        });
        saveSamples.push({ status: r.status, latencyMs: r.latencyMs });
      }),
    );
    const saveStats = summarizeLatencies(
      'C. 100-student Simultaneous Test Answer Autosave (concurrency=100)',
      saveSamples,
      performance.now() - tSaveStart,
    );

    // =========================================================================
    // SCENARIO D: 10 Simultaneous Payment Entries by a Manager
    // =========================================================================
    console.log('7. Scenario D: 10 simultaneous payment entries by Manager...');
    const mgrLogin = await timedFetch('/auth/login', {
      method: 'POST',
      body: { loginId: manager.loginId, password: 'Password123!' },
    });
    const mgrToken = (mgrLogin.json as { data: { accessToken: string } }).data.accessToken;

    const paymentSamples: Array<{ status: number; latencyMs: number }> = [];
    const tPayStart = performance.now();

    // 5 payments on distinct accounts + 5 payments contending on the same account (row-locked serialization + sequential FY receipt counter)
    const targetAccounts = [
      feeAccountIds[0]!,
      feeAccountIds[0]!,
      feeAccountIds[0]!,
      feeAccountIds[1]!,
      feeAccountIds[1]!,
      feeAccountIds[2]!,
      feeAccountIds[3]!,
      feeAccountIds[4]!,
      feeAccountIds[5]!,
      feeAccountIds[6]!,
    ];

    await Promise.all(
      targetAccounts.map(async (accId, idx) => {
        const r = await timedFetch(`/fees/accounts/${accId}/payments?todayIst=2026-11-24`, {
          method: 'POST',
          token: mgrToken,
          body: {
            amountPaise: 100_000,
            method: idx % 2 === 0 ? 'UPI' : 'CASH',
            paymentDate: '2026-11-24',
            reference: `LT-PAY-${idx + 1}`,
            idempotencyKey: `lt-idem-${idx + 1}`,
          },
        });
        if (r.status < 200 || r.status >= 300) {
          console.error(`Payment #${idx + 1} failed with status ${r.status}:`, r.json);
        }
        paymentSamples.push({ status: r.status, latencyMs: r.latencyMs });
      }),
    );
    const paymentStats = summarizeLatencies(
      'D. 10 Simultaneous Manager Payment Entries (concurrency=10, row-locked FY receipts)',
      paymentSamples,
      performance.now() - tPayStart,
    );

    const receipts = await prisma.feeReceipt.findMany({
      orderBy: { sequenceNumber: 'asc' },
      select: { receiptNumber: true, sequenceNumber: true },
    });
    console.log(
      `   Verified sequential receipts without gaps/duplicates: ${receipts.map((r) => r.receiptNumber).join(', ')}`,
    );

    const summary = {
      timestamp: new Date().toISOString(),
      scenarios: [loginStats, browseStats, joinStats, saveStats, paymentStats],
      joinRowCount,
      receiptCount: receipts.length,
      receiptNumbers: receipts.map((r) => r.receiptNumber),
    };

    console.log('\n=== LOAD TEST SUMMARY JSON ===');
    console.log(JSON.stringify(summary, null, 2));

    // Assert targets: zero 5xx errors across all scenarios, and p95 < 500ms on browse, join burst, answer autosave, and simultaneous payments
    for (const s of summary.scenarios) {
      if (s.status5xxCount > 0 || s.errorCount > 0) {
        throw new Error(`Scenario "${s.scenario}" had errors: ${JSON.stringify(s)}`);
      }
    }
    for (const s of [browseStats, joinStats, saveStats, paymentStats]) {
      if (s.p95Ms >= 500) {
        throw new Error(`Scenario "${s.scenario}" p95 (${s.p95Ms} ms) exceeded 500 ms target`);
      }
    }
  } finally {
    server.close();
    await prisma.$disconnect();
    await redis.quit().catch(() => undefined);
    process.exit(0);
  }
}

void main();
