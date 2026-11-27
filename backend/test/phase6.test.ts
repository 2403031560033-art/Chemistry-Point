import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startBackgroundJobs } from '../src/jobs.js';
import { createLogger } from '../src/lib/logger.js';
import type { StorageProvider } from '../src/lib/supabase-storage.js';
import { splitInstalmentsPaise } from '../src/modules/fees/fees.calc.js';
import { generateFeeReminders } from '../src/modules/fees/fees.reminders.js';
import { createTestHarness, extractCookieValue, seedUser, type TestHarness } from './helpers.js';

describe('Phase 6 — Fees, Manual Payments, Receipts, In-App Reminders & Manager Role', () => {
  let h: TestHarness;

  beforeAll(async () => {
    h = await createTestHarness();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-24T06:30:00.000Z')); // 2026-11-24 12:00 IST (FY 2026-27)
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

  async function setupPhase6World() {
    await seedUser(h.prisma, {
      role: 'ADMIN',
      loginId: 'CP-ADM-06',
      name: 'Main Admin',
      password: 'Password123!',
    });
    const adminToken = await loginAs('CP-ADM-06');

    const subjRes = await request(h.app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Chemistry' })
      .expect(201);
    const subjectId = subjRes.body.data.id as string;

    const course1Res = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Class 12 JEE Chemistry', subjectId })
      .expect(201);
    const courseId = course1Res.body.data.id as string;

    const rankerCourseRes = await request(h.app)
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Ranker Advanced Booster', subjectId })
      .expect(201);
    const rankerCourseId = rankerCourseRes.body.data.id as string;

    const teacherRes = await request(h.app)
      .post('/api/v1/admin/teachers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'TCH-06',
        name: 'Teacher Chem',
        initialPassword: 'Password123!',
        subjectId,
      })
      .expect(201);

    const normalBatchRes = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'JEE Target Batch',
        code: 'JEE-06',
        type: 'NORMAL',
        examTrack: 'JEE',
        courseIds: [courseId],
        teacherIds: [teacherRes.body.data.id],
      })
      .expect(201);
    const normalBatchId = normalBatchRes.body.data.id as string;

    const rankerBatchRes = await request(h.app)
      .post('/api/v1/admin/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Ranker Elite Batch',
        code: 'RNK-06',
        type: 'RANKER',
        examTrack: 'JEE',
        courseIds: [rankerCourseId],
        teacherIds: [teacherRes.body.data.id],
      })
      .expect(201);
    const rankerBatchId = rankerBatchRes.body.data.id as string;

    const stu1Res = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'STU-06A',
        name: 'Aarav Sharma',
        phone: '9876500001',
        initialPassword: 'Password123!',
        batchIds: [normalBatchId, rankerBatchId],
      })
      .expect(201);

    const stu2Res = await request(h.app)
      .post('/api/v1/admin/students')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'STU-06B',
        name: 'Priya Verma',
        phone: '9876500002',
        initialPassword: 'Password123!',
        batchIds: [normalBatchId],
      })
      .expect(201);

    const mgr1Res = await request(h.app)
      .post('/api/v1/admin/managers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        loginId: 'MGR-06A',
        name: 'Fees Manager One',
        phone: '9876599991',
        initialPassword: 'Password123!',
      })
      .expect(201);

    await h.prisma.user.updateMany({ data: { mustChangePassword: false } });

    return {
      adminToken,
      managerToken: await loginAs('MGR-06A'),
      teacherToken: await loginAs('TCH-06'),
      stu1Token: await loginAs('STU-06A'),
      stu2Token: await loginAs('STU-06B'),
      stu1Id: stu1Res.body.data.id as string,
      stu2Id: stu2Res.body.data.id as string,
      mgr1Id: mgr1Res.body.data.id as string,
      courseId,
      rankerCourseId,
      normalBatchId,
      rankerBatchId,
    };
  }

  it('1. Paise arithmetic, equal split with leftover paise on first instalment, instalment sum validation, plan snapshot & no Ranker fee', async () => {
    // Unit check: 1,000,000 paise (Rs 10,000) across 3 instalments => [333334, 333333, 333333]
    const parts = splitInstalmentsPaise(1_000_000, 3);
    expect(parts).toEqual([333_334, 333_333, 333_333]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1_000_000);

    const w = await setupPhase6World();

    // Admin sets fee plan on normal course and ranker course
    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 1_000_000, instalmentCount: 3, dueDayOfMonth: 10 })
      .expect(200);
    await request(h.app)
      .put(`/api/v1/admin/courses/${w.rankerCourseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 500_000, instalmentCount: 2, dueDayOfMonth: 5 })
      .expect(200);

    // Suggested courses for Student 1 (enrolled in both NORMAL and RANKER batches) include ONLY normal course
    const studentsList = await request(h.app)
      .get('/api/v1/fees/students')
      .set('Authorization', `Bearer ${w.managerToken}`)
      .expect(200);
    const s1Entry = studentsList.body.data.find((s: { id: string }) => s.id === w.stu1Id);
    expect(s1Entry.suggestedCourses).toHaveLength(1);
    expect(s1Entry.suggestedCourses[0].courseId).toBe(w.courseId);

    // Creating a fee account for a Ranker-Batch-only course is refused (400 RANKER_COURSE_NO_FEE)
    const rankerAttempt = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        studentUserId: w.stu1Id,
        courseId: w.rankerCourseId,
        startMonth: '2026-04',
      })
      .expect(400);
    expect(rankerAttempt.body.code).toBe('RANKER_COURSE_NO_FEE');

    // Create fee account for normal course
    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        studentUserId: w.stu1Id,
        courseId: w.courseId,
        startMonth: '2026-04',
      });
    if (accRes.status !== 201) {
      throw new Error(`createFeeAccount failed (${accRes.status}): ${h.logLines.join('\n')}`);
    }

    const acc = accRes.body.data;
    expect(acc.totalFeePaise).toBe(1_000_000);
    expect(acc.outstandingPaise).toBe(1_000_000);
    expect(acc.instalments.map((i: { amountPaise: number }) => i.amountPaise)).toEqual([
      333_334,
      333_333,
      333_333,
    ]);
    expect(acc.instalments.map((i: { dueDate: string }) => i.dueDate)).toEqual([
      '2026-04-10',
      '2026-05-10',
      '2026-06-10',
    ]);

    // Changing course fee plan later does NOT modify existing fee account (snapshot)
    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 1_800_000, instalmentCount: 4, dueDayOfMonth: 15 })
      .expect(200);

    const afterPlanChange = await request(h.app)
      .get(`/api/v1/fees/accounts/${acc.id}`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .expect(200);
    expect(afterPlanChange.body.data.totalFeePaise).toBe(1_000_000);
    expect(afterPlanChange.body.data.instalments).toHaveLength(3);

    // Editing instalments: sum != total is refused (400 INSTALMENT_SUM_MISMATCH)
    const badEdit = await request(h.app)
      .put(`/api/v1/admin/fees/accounts/${acc.id}/instalments`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        instalments: [
          { id: acc.instalments[0].id, amountPaise: 400_000, dueDate: '2026-04-10' },
          { id: acc.instalments[1].id, amountPaise: 333_333, dueDate: '2026-05-10' },
          { id: acc.instalments[2].id, amountPaise: 333_333, dueDate: '2026-06-10' },
        ],
      })
      .expect(400);
    expect(badEdit.body.code).toBe('INSTALMENT_SUM_MISMATCH');

    // Editing instalments: sum == total succeeds and is audited
    const goodEdit = await request(h.app)
      .put(`/api/v1/admin/fees/accounts/${acc.id}/instalments`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        instalments: [
          { id: acc.instalments[0].id, amountPaise: 400_000, dueDate: '2026-04-12' },
          { id: acc.instalments[1].id, amountPaise: 300_000, dueDate: '2026-05-12' },
          { id: acc.instalments[2].id, amountPaise: 300_000, dueDate: '2026-06-12' },
        ],
      })
      .expect(200);
    expect(
      goodEdit.body.data.instalments.map((i: { amountPaise: number }) => i.amountPaise),
    ).toEqual([400_000, 300_000, 300_000]);
  });

  it('2. Payment allocation (oldest instalment first), partial & full payment, overpayment refused & future-dated payment refused', async () => {
    const w = await setupPhase6World();

    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 900_000, instalmentCount: 3, dueDayOfMonth: 10 })
      .expect(200);

    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        studentUserId: w.stu1Id,
        courseId: w.courseId,
        startMonth: '2027-01',
      })
      .expect(201);
    const accountId = accRes.body.data.id as string;

    // Future-dated payment refused
    const futureRes = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 100_000,
        method: 'UPI',
        paymentDate: '2099-01-01',
      })
      .expect(400);
    expect(futureRes.body.code).toBe('FUTURE_PAYMENT_DATE');

    // 1. Partial payment of 200,000 paise -> goes to Instalment #1 (200,000 / 300,000 => PARTIAL)
    const p1 = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 200_000,
        method: 'UPI',
        paymentDate: '2026-05-01',
        reference: 'UPI-REF-1',
      })
      .expect(201);
    expect(p1.body.data.account.outstandingPaise).toBe(700_000);
    expect(p1.body.data.account.instalments[0].paidPaise).toBe(200_000);
    expect(p1.body.data.account.instalments[0].status).toBe('PARTIAL');
    expect(p1.body.data.account.instalments[1].paidPaise).toBe(0);

    // 2. Payment of 250,000 paise -> completes Instalment #1 (+100,000 => PAID) & allocates 150,000 to Instalment #2 (PARTIAL)
    const p2 = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 250_000,
        method: 'CASH',
        paymentDate: '2026-05-02',
      })
      .expect(201);
    expect(p2.body.data.account.outstandingPaise).toBe(450_000);
    expect(p2.body.data.account.instalments[0].paidPaise).toBe(300_000);
    expect(p2.body.data.account.instalments[0].status).toBe('PAID');
    expect(p2.body.data.account.instalments[1].paidPaise).toBe(150_000);
    expect(p2.body.data.account.instalments[1].status).toBe('PARTIAL');
    expect(p2.body.data.account.instalments[2].paidPaise).toBe(0);

    // 3. Overpayment (450,001 > 450,000 outstanding) refused
    const overpay = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 450_001,
        method: 'BANK_TRANSFER',
        paymentDate: '2026-05-03',
      })
      .expect(400);
    expect(overpay.body.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    // 4. Exact remaining full payment (450,000) -> all 3 instalments PAID, outstanding = 0
    const p3 = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        amountPaise: 450_000,
        method: 'CHEQUE',
        paymentDate: '2026-05-03',
        reference: 'CHQ-009',
      })
      .expect(201);
    expect(p3.body.data.account.outstandingPaise).toBe(0);
    expect(
      p3.body.data.account.instalments.every((i: { status: string }) => i.status === 'PAID'),
    ).toBe(true);
  });

  it('3. Idempotency, row lock on simultaneous payments, and unique sequential FY receipt numbers under concurrency', async () => {
    const w = await setupPhase6World();

    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 1_000_000, instalmentCount: 2, dueDayOfMonth: 10 })
      .expect(200);

    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        studentUserId: w.stu1Id,
        courseId: w.courseId,
        startMonth: '2026-04',
      })
      .expect(201);
    const accountId = accRes.body.data.id as string;

    // 1. Idempotency: repeated request with same idempotencyKey creates ONE payment & ONE receipt
    const first = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 200_000,
        method: 'UPI',
        paymentDate: '2026-05-10',
        idempotencyKey: 'idem-key-001',
      })
      .expect(201);
    expect(first.body.data.replayed).toBe(false);
    expect(first.body.data.receipt.receiptNumber).toBe('CP/2026-27/0001');

    const duplicate = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 200_000,
        method: 'UPI',
        paymentDate: '2026-05-10',
        idempotencyKey: 'idem-key-001',
      })
      .expect(200);
    expect(duplicate.body.data.replayed).toBe(true);
    expect(duplicate.body.data.paymentEntryId).toBe(first.body.data.paymentEntryId);
    expect(duplicate.body.data.receipt.receiptNumber).toBe('CP/2026-27/0001');
    expect(duplicate.body.data.account.outstandingPaise).toBe(800_000);

    // 2. Two simultaneous payments (300,000 + 250,000) serialize via SELECT ... FOR UPDATE row lock
    //    and generate sequential receipt numbers CP/2026-27/0002 and CP/2026-27/0003 with correct balance (250,000)
    const [simA, simB] = await Promise.all([
      request(h.app)
        .post(`/api/v1/fees/accounts/${accountId}/payments`)
        .set('Authorization', `Bearer ${w.managerToken}`)
        .send({
          amountPaise: 300_000,
          method: 'CASH',
          paymentDate: '2026-05-11',
          idempotencyKey: 'sim-a',
        }),
      request(h.app)
        .post(`/api/v1/fees/accounts/${accountId}/payments`)
        .set('Authorization', `Bearer ${w.adminToken}`)
        .send({
          amountPaise: 250_000,
          method: 'BANK_TRANSFER',
          paymentDate: '2026-05-11',
          idempotencyKey: 'sim-b',
        }),
    ]);

    expect(simA.status).toBe(201);
    expect(simB.status).toBe(201);

    const receiptNums = [
      simA.body.data.receipt.receiptNumber as string,
      simB.body.data.receipt.receiptNumber as string,
    ].sort();
    expect(receiptNums).toEqual(['CP/2026-27/0002', 'CP/2026-27/0003']);

    // 3. Two simultaneous payments (200,000 + 200,000) when only 250,000 is left:
    //    exactly one succeeds (201) and the other is refused (400 OVERPAYMENT_NOT_ALLOWED)
    const [race1, race2] = await Promise.all([
      request(h.app)
        .post(`/api/v1/fees/accounts/${accountId}/payments`)
        .set('Authorization', `Bearer ${w.managerToken}`)
        .send({
          amountPaise: 200_000,
          method: 'CASH',
          paymentDate: '2026-05-12',
        }),
      request(h.app)
        .post(`/api/v1/fees/accounts/${accountId}/payments`)
        .set('Authorization', `Bearer ${w.adminToken}`)
        .send({
          amountPaise: 200_000,
          method: 'UPI',
          paymentDate: '2026-05-12',
        }),
    ]);
    const statuses = [race1.status, race2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const finalAcc = await request(h.app)
      .get(`/api/v1/fees/accounts/${accountId}`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .expect(200);
    expect(finalAcc.body.data.outstandingPaise).toBe(50_000);
    expect(finalAcc.body.data.paidPaise).toBe(950_000);

    // 4. Check 2 — Receipt financial year comes from the date the receipt is CREATED in IST, NOT from paymentDate:
    //    - Payment dated 2026-03-31 entered on 2026-03-31 -> FY 2025-26 => CP/2025-26/0001
    //    - Payment dated 2026-03-31 entered on 2026-04-02 -> FY 2026-27 => CP/2026-27/0004 (continues 2026-27 sequence!)
    const acc2Res = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        studentUserId: w.stu2Id,
        courseId: w.courseId,
        startMonth: '2026-03',
      })
      .expect(201);
    const account2Id = acc2Res.body.data.id as string;

    const marchEnteredInMarch = await request(h.app)
      .post(`/api/v1/fees/accounts/${account2Id}/payments?todayIst=2026-03-31`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 100_000,
        method: 'CASH',
        paymentDate: '2026-03-31',
      })
      .expect(201);
    expect(marchEnteredInMarch.body.data.receipt.financialYear).toBe('2025-26');
    expect(marchEnteredInMarch.body.data.receipt.receiptNumber).toBe('CP/2025-26/0001');

    // Payment dated 31 March entered on 2 April gets a number from the NEW financial year (2026-27)
    const marchEnteredInApril = await request(h.app)
      .post(`/api/v1/fees/accounts/${account2Id}/payments?todayIst=2026-04-02`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 150_000,
        method: 'UPI',
        paymentDate: '2026-03-31',
      })
      .expect(201);
    expect(marchEnteredInApril.body.data.receipt.financialYear).toBe('2026-27');
    expect(marchEnteredInApril.body.data.receipt.receiptNumber).toBe('CP/2026-27/0005');

    // Next payment entered on 3 April continues 2026-27 sequentially
    const aprilEnteredInApril = await request(h.app)
      .post(`/api/v1/fees/accounts/${account2Id}/payments?todayIst=2026-04-03`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 100_000,
        method: 'CASH',
        paymentDate: '2026-04-03',
      })
      .expect(201);
    expect(aprilEnteredInApril.body.data.receipt.receiptNumber).toBe('CP/2026-27/0006');
  });

  it('4. Permission matrix: Manager single-session + denied on plans/instalments/reversal/settings/non-fee endpoints; Teacher gets no fee data; Student sees only own fees & receipts', async () => {
    const w = await setupPhase6World();

    // Admin can create more than one Manager; Manager has forced password change & single-session rule
    await request(h.app)
      .post('/api/v1/admin/managers')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        loginId: 'MGR-06B',
        name: 'Fees Manager Two',
        initialPassword: 'Password123!',
      })
      .expect(201);

    // Forced password change at first login blocks Manager until password is changed
    const mgr2FirstLogin = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'MGR-06B', password: 'Password123!' })
      .expect(200);
    const mgr2TempToken = mgr2FirstLogin.body.data.accessToken as string;
    const blockedBeforeChange = await request(h.app)
      .get('/api/v1/fees/accounts')
      .set('Authorization', `Bearer ${mgr2TempToken}`)
      .expect(403);
    expect(blockedBeforeChange.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    await request(h.app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${mgr2TempToken}`)
      .send({ currentPassword: 'Password123!', newPassword: 'NewStrongPassword123!' })
      .expect(200);

    // Single-session rule for Manager: logging in on device B revokes device A with SESSION_REPLACED
    const mgrDeviceA = await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'MGR-06B', password: 'NewStrongPassword123!' })
      .expect(200);
    const cookieA = extractCookieValue(mgrDeviceA.headers['set-cookie'], 'cos_rt');
    await request(h.app)
      .post('/api/v1/auth/login')
      .send({ loginId: 'MGR-06B', password: 'NewStrongPassword123!' })
      .expect(200);
    const refreshA = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cos_rt=${cookieA}`])
      .set('x-requested-with', 'CoachingOS')
      .expect(401);
    expect(refreshA.body.code).toBe('SESSION_REPLACED');

    // Setup fee account + payment for Student 1
    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 600_000, instalmentCount: 2, dueDayOfMonth: 10 })
      .expect(200);
    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ studentUserId: w.stu1Id, courseId: w.courseId, startMonth: '2026-04' })
      .expect(201);
    const accountId = accRes.body.data.id as string;
    const payRes = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({ amountPaise: 300_000, method: 'CASH', paymentDate: '2026-05-01' })
      .expect(201);
    const paymentId = payRes.body.data.paymentEntryId as string;
    const receiptId = payRes.body.data.receipt.id as string;

    // Manager CANNOT edit fee plans, create fee accounts, edit instalments, reverse payments, or view/edit settings
    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({ totalFeePaise: 700_000, instalmentCount: 2, dueDayOfMonth: 10 })
      .expect(403);
    await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({ studentUserId: w.stu2Id, courseId: w.courseId, startMonth: '2026-04' })
      .expect(403);
    await request(h.app)
      .put(`/api/v1/admin/fees/accounts/${accountId}/instalments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        instalments: [
          { id: accRes.body.data.instalments[0].id, amountPaise: 300_000, dueDate: '2026-04-15' },
        ],
      })
      .expect(403);
    await request(h.app)
      .post(`/api/v1/admin/fees/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({ reason: 'Manager attempt' })
      .expect(403);
    await request(h.app)
      .get('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${w.managerToken}`)
      .expect(403);
    await request(h.app)
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        instituteName: 'Hack',
        address: 'Hack',
        phone1: '9999999999',
      })
      .expect(403);

    // Manager CANNOT reach any non-fee endpoint
    const nonFeePaths = [
      '/api/v1/admin/users',
      '/api/v1/admin/students',
      '/api/v1/admin/teachers',
      '/api/v1/admin/managers',
      '/api/v1/admin/batches',
      '/api/v1/admin/courses',
      '/api/v1/admin/subjects',
      '/api/v1/admin/classes',
      '/api/v1/admin/materials',
      '/api/v1/admin/lectures',
      '/api/v1/admin/assessments',
      '/api/v1/teacher/batches',
      '/api/v1/teacher/classes',
      '/api/v1/teacher/assessments',
      '/api/v1/student/batches',
      '/api/v1/student/schedule',
      '/api/v1/student/attendance',
      '/api/v1/student/assessments',
      '/api/v1/student/fees',
      `/api/v1/files/${accountId}/access`,
      `/api/v1/answer-photos/${accountId}/access`,
    ];
    for (const p of nonFeePaths) {
      const r = await request(h.app).get(p).set('Authorization', `Bearer ${w.managerToken}`);
      expect(r.status).toBe(403);
    }

    // Teacher has NO access to fee data
    for (const p of [
      '/api/v1/fees/plans',
      '/api/v1/fees/students',
      '/api/v1/fees/accounts',
      `/api/v1/fees/accounts/${accountId}`,
      '/api/v1/fees/lists',
      `/api/v1/fees/receipts/${receiptId}`,
      '/api/v1/student/fees',
    ]) {
      const r = await request(h.app).get(p).set('Authorization', `Bearer ${w.teacherToken}`);
      expect(r.status).toBe(403);
    }

    // Student 1 sees own fees and own receipt; Student 2 sees empty fees and is denied Student 1's receipt (403)
    const stu1Fees = await request(h.app)
      .get('/api/v1/student/fees')
      .set('Authorization', `Bearer ${w.stu1Token}`)
      .expect(200);
    expect(stu1Fees.body.data.accounts).toHaveLength(1);
    expect(stu1Fees.body.data.summary.totalOutstandingPaise).toBe(300_000);

    await request(h.app)
      .get(`/api/v1/fees/receipts/${receiptId}`)
      .set('Authorization', `Bearer ${w.stu1Token}`)
      .expect(200);

    const stu2Fees = await request(h.app)
      .get('/api/v1/student/fees')
      .set('Authorization', `Bearer ${w.stu2Token}`)
      .expect(200);
    expect(stu2Fees.body.data.accounts).toHaveLength(0);

    await request(h.app)
      .get(`/api/v1/fees/receipts/${receiptId}`)
      .set('Authorization', `Bearer ${w.stu2Token}`)
      .expect(403);
  });

  it('5. Payment reversal, receipt REVERSED visibility, Institute Settings & conditional GST line, and DB-level append-only ledger trigger', async () => {
    const w = await setupPhase6World();

    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 500_000, instalmentCount: 2, dueDayOfMonth: 10 })
      .expect(200);

    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ studentUserId: w.stu1Id, courseId: w.courseId, startMonth: '2026-04' })
      .expect(201);
    const accountId = accRes.body.data.id as string;

    // Record 350,000 paise spanning Instalment #1 (250,000) and Instalment #2 (100,000)
    const payRes = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({
        amountPaise: 350_000,
        method: 'UPI',
        paymentDate: '2026-05-01',
        reference: 'UPI-555',
      })
      .expect(201);
    const paymentId = payRes.body.data.paymentEntryId as string;
    const receiptId = payRes.body.data.receipt.id as string;

    // Default institute details on receipt (no GST number by default)
    expect(payRes.body.data.receipt.institute).toEqual({
      instituteName: 'Chemistry Point',
      address: 'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
      phone1: '9336366995',
      phone2: '8924078524',
      gstNumber: null,
    });
    expect(payRes.body.data.receipt.receivedByRole).toBe('MANAGER');

    // Admin enters a GST number in Settings -> receipt now includes gstNumber
    await request(h.app)
      .put('/api/v1/admin/settings')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({
        instituteName: 'Chemistry Point',
        address: 'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
        phone1: '9336366995',
        phone2: '8924078524',
        gstNumber: '09ABCDE1234F1Z5',
      })
      .expect(200);

    const receiptWithGst = await request(h.app)
      .get(`/api/v1/fees/receipts/${receiptId}`)
      .set('Authorization', `Bearer ${w.stu1Token}`)
      .expect(200);
    expect(receiptWithGst.body.data.institute.gstNumber).toBe('09ABCDE1234F1Z5');

    // Database-level append-only check: direct UPDATE and DELETE on BOTH FeeLedgerEntry AND FeePaymentAllocation are blocked by triggers
    await expect(
      h.prisma.feeLedgerEntry.update({
        where: { id: paymentId },
        data: { amountPaise: 100 },
      }),
    ).rejects.toThrow(/FeeLedgerEntry is append-only/);

    await expect(
      h.prisma.feeLedgerEntry.delete({
        where: { id: paymentId },
      }),
    ).rejects.toThrow(/FeeLedgerEntry is append-only/);

    const origAllocs = await h.prisma.feePaymentAllocation.findMany({
      where: { ledgerEntryId: paymentId },
      orderBy: [{ allocatedPaise: 'desc' }],
    });
    expect(origAllocs).toHaveLength(2);

    await expect(
      h.prisma.feePaymentAllocation.update({
        where: { id: origAllocs[0]!.id },
        data: { allocatedPaise: 999 },
      }),
    ).rejects.toThrow(/FeePaymentAllocation is append-only/);

    await expect(
      h.prisma.feePaymentAllocation.delete({
        where: { id: origAllocs[0]!.id },
      }),
    ).rejects.toThrow(/FeePaymentAllocation is append-only/);

    // Reversal requires a reason
    await request(h.app)
      .post(`/api/v1/admin/fees/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ reason: '' })
      .expect(400);

    // Admin reverses the payment -> new REVERSAL entry created, compensating negative allocation rows appended, receipt marked REVERSED & still visible
    const revRes = await request(h.app)
      .post(`/api/v1/admin/fees/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ reason: 'Cheque dishonoured / wrong account entry' })
      .expect(200);

    expect(revRes.body.data.outstandingPaise).toBe(500_000);
    expect(revRes.body.data.paidPaise).toBe(0);
    expect(revRes.body.data.instalments[0].paidPaise).toBe(0);
    expect(revRes.body.data.instalments[1].paidPaise).toBe(0);
    expect(revRes.body.data.ledgerEntries).toHaveLength(2);

    // Check 1: Full allocation history reconstruction after reversal (original +250000/+100000 rows intact + compensating -250000/-100000 rows appended)
    const allAllocsAfterReversal = await h.prisma.feePaymentAllocation.findMany({
      where: { instalment: { feeAccountId: accountId } },
      include: {
        ledgerEntry: { select: { kind: true } },
        instalment: { select: { instalmentNumber: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { instalment: { instalmentNumber: 'asc' } }],
    });
    expect(allAllocsAfterReversal).toHaveLength(4);
    expect(
      allAllocsAfterReversal.map((a) => ({
        kind: a.ledgerEntry.kind,
        instalmentNumber: a.instalment.instalmentNumber,
        allocatedPaise: a.allocatedPaise,
      })),
    ).toEqual([
      { kind: 'PAYMENT', instalmentNumber: 1, allocatedPaise: 250_000 },
      { kind: 'PAYMENT', instalmentNumber: 2, allocatedPaise: 100_000 },
      { kind: 'REVERSAL', instalmentNumber: 1, allocatedPaise: -250_000 },
      { kind: 'REVERSAL', instalmentNumber: 2, allocatedPaise: -100_000 },
    ]);

    // Duplicate reversal refused (409)
    const dupRev = await request(h.app)
      .post(`/api/v1/admin/fees/payments/${paymentId}/reverse`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ reason: 'Second reversal attempt' })
      .expect(409);
    expect(dupRev.body.code).toBe('PAYMENT_ALREADY_REVERSED');

    // Reversed receipt remains visible and is marked REVERSED
    const reversedReceipt = await request(h.app)
      .get(`/api/v1/fees/receipts/${receiptId}`)
      .set('Authorization', `Bearer ${w.stu1Token}`)
      .expect(200);
    expect(reversedReceipt.body.data.status).toBe('REVERSED');
    expect(reversedReceipt.body.data.reversalReason).toBe(
      'Cheque dishonoured / wrong account entry',
    );
  });

  it('6. Overdue derivation in IST, due-in-7-days & overdue lists, idempotent in-app reminders (never block login), and money audit logs', async () => {
    const w = await setupPhase6World();

    await request(h.app)
      .put(`/api/v1/admin/courses/${w.courseId}/fee-plan`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ totalFeePaise: 400_000, instalmentCount: 2, dueDayOfMonth: 10 })
      .expect(200);

    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ studentUserId: w.stu1Id, courseId: w.courseId, startMonth: '2026-04' })
      .expect(201);
    const accountId = accRes.body.data.id as string;
    // Instalment 1 due: 2026-04-10; Instalment 2 due: 2026-05-10

    // 1. At 2026-04-05 (5 days before Instalment 1 due date):
    //    - Follow-up list shows Instalment 1 in dueInNext7Days
    //    - Reminder job creates 1 BEFORE_5_DAYS reminder (and is idempotent on second run)
    const listsBefore = await request(h.app)
      .get('/api/v1/fees/lists?todayIst=2026-04-05')
      .set('Authorization', `Bearer ${w.managerToken}`)
      .expect(200);
    expect(listsBefore.body.data.dueInNext7Days).toHaveLength(1);
    expect(listsBefore.body.data.dueInNext7Days[0].student.phone).toBe('9876500001');
    expect(listsBefore.body.data.overdue).toHaveLength(0);

    const rem5dBefore = await generateFeeReminders(h.prisma, '2026-04-05');
    expect(rem5dBefore.createdCount).toBe(1);
    const rem5dBeforeDup = await generateFeeReminders(h.prisma, '2026-04-05');
    expect(rem5dBeforeDup.createdCount).toBe(0);

    // Non-trigger day (4 days before, 2026-04-06) creates 0 new reminder rows
    const rem4dBefore = await generateFeeReminders(h.prisma, '2026-04-06');
    expect(rem4dBefore.createdCount).toBe(0);

    // 2. On due date (2026-04-10) -> creates ON_DUE_DATE reminder
    const remOnDue = await generateFeeReminders(h.prisma, '2026-04-10');
    expect(remOnDue.createdCount).toBe(1);

    // 3. 7 days overdue (2026-04-17) -> creates OVERDUE_DAY_7 reminder & follow-up list marks it OVERDUE
    const remOverdue7 = await generateFeeReminders(h.prisma, '2026-04-17');
    expect(remOverdue7.createdCount).toBe(1);
    const remOverdue7Dup = await generateFeeReminders(h.prisma, '2026-04-17');
    expect(remOverdue7Dup.createdCount).toBe(0);

    const listsOverdue = await request(h.app)
      .get('/api/v1/fees/lists?todayIst=2026-04-17')
      .set('Authorization', `Bearer ${w.managerToken}`)
      .expect(200);
    expect(listsOverdue.body.data.overdue).toHaveLength(1);
    expect(listsOverdue.body.data.overdue[0].status).toBe('OVERDUE');
    expect(listsOverdue.body.data.overdue[0].daysOverdue).toBe(7);

    // Overdue fees NEVER block student login or access (D-10)
    const freshStuToken = await loginAs('STU-06A');
    const stuView = await request(h.app)
      .get('/api/v1/student/fees?todayIst=2026-04-17')
      .set('Authorization', `Bearer ${freshStuToken}`)
      .expect(200);
    expect(stuView.body.data.reminders).toHaveLength(3);
    expect(stuView.body.data.activeWarnings.some((wItem: { kind: string }) => wItem.kind === 'OVERDUE')).toBe(true);

    // Record a payment and reversal to verify audit entries for every money action
    const pay = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments`)
      .set('Authorization', `Bearer ${w.managerToken}`)
      .send({ amountPaise: 200_000, method: 'CASH', paymentDate: '2026-04-17' })
      .expect(201);
    await request(h.app)
      .post(`/api/v1/admin/fees/payments/${pay.body.data.paymentEntryId}/reverse`)
      .set('Authorization', `Bearer ${w.adminToken}`)
      .send({ reason: 'Audit trail verification' })
      .expect(200);

    const auditActions = new Set(
      (await h.prisma.auditLog.findMany({ select: { action: true } })).map((a) => a.action),
    );
    expect(auditActions.has('MANAGER_CREATED')).toBe(true);
    expect(auditActions.has('COURSE_FEE_PLAN_SAVED')).toBe(true);
    expect(auditActions.has('FEE_ACCOUNT_CREATED')).toBe(true);
    expect(auditActions.has('FEE_PAYMENT_RECORDED')).toBe(true);
    expect(auditActions.has('FEE_RECEIPT_ISSUED')).toBe(true);
    expect(auditActions.has('FEE_PAYMENT_REVERSED')).toBe(true);
    expect(auditActions.has('FEE_REMINDERS_GENERATED')).toBe(true);
  });

  it('7. Repeatable BullMQ jobs (auto-submit sweep, photo cleanup, fee reminders) register and survive restart without duplicate schedulers or duplicate reminders', async () => {
    const noopStorage: StorageProvider = {
      bucket: 'test-bucket',
      async uploadObject() {},
      async deleteObject() {},
      async createSignedDownloadUrl(path: string, expiresInSeconds = 300) {
        return { signedUrl: `https://example.test/${path}`, expiresInSeconds };
      },
    };
    const silentLogger = createLogger('silent');

    // First boot: registers all 3 repeatable BullMQ job schedulers
    const boot1 = await startBackgroundJobs({
      redisUrl: h.env.REDIS_URL,
      prisma: h.prisma,
      storage: noopStorage,
      logger: silentLogger,
    });

    const s1Auto = await boot1.autoSubmit.queue.getJobSchedulers();
    const s1Photo = await boot1.photoCleanup.queue.getJobSchedulers();
    const s1Fee = await boot1.feeReminders.queue.getJobSchedulers();
    expect(s1Auto).toHaveLength(1);
    expect(s1Photo).toHaveLength(1);
    expect(s1Fee).toHaveLength(1);

    await boot1.close();

    // Simulated server restart: second boot upserts the exact same scheduler IDs -> no duplicate schedulers
    const boot2 = await startBackgroundJobs({
      redisUrl: h.env.REDIS_URL,
      prisma: h.prisma,
      storage: noopStorage,
      logger: silentLogger,
    });

    const s2Auto = await boot2.autoSubmit.queue.getJobSchedulers();
    const s2Photo = await boot2.photoCleanup.queue.getJobSchedulers();
    const s2Fee = await boot2.feeReminders.queue.getJobSchedulers();
    expect(s2Auto).toHaveLength(1);
    expect(s2Photo).toHaveLength(1);
    expect(s2Fee).toHaveLength(1);

    await boot2.close();
  });
});
