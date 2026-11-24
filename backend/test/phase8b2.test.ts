import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCompressedBackup,
  pruneBackupsWithRetention,
  resolvePgBin,
  restoreCompressedBackup,
} from '../scripts/backup-db.js';
import { runDemoSeed } from '../src/scripts/seed-demo.js';
import { createTestHarness, seedUser, type TestHarness } from './helpers.js';

describe('Phase 8B-2 — Backups, Restore Verification, Retention Policy & Demo Seed Guardrails', () => {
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

  it('1. Automated PostgreSQL Backup, 14-Daily / 8-Weekly Retention & Restore Verification: dumps database, restores into temporary coachingos_restore_verify DB, verifies row counts, fee ledger & allocation totals, and confirms append-only triggers still exist and block UPDATE/DELETE', async () => {
    // 1. Seed users, course, batch, fee account, two payments, and one reversal via real API
    const admin = await seedUser(h.prisma, {
      loginId: 'ADM-BKP',
      role: 'ADMIN',
      name: 'Backup Admin',
      password: 'Password123!',
    });
    const manager = await seedUser(h.prisma, {
      loginId: 'MGR-BKP',
      role: 'MANAGER',
      name: 'Backup Manager',
      password: 'Password123!',
    });
    const stu = await seedUser(h.prisma, {
      loginId: 'STU-BKP-1',
      role: 'STUDENT',
      name: 'Backup Student',
      password: 'Password123!',
    });

    const subject = await h.prisma.subject.create({
      data: { name: 'Chemistry', nameNormalized: 'chemistry' },
    });
    const course = await h.prisma.course.create({
      data: { title: 'JEE Chemistry Backup Course', subjectId: subject.id },
    });
    const batch = await h.prisma.batch.create({
      data: {
        name: 'JEE Backup Batch',
        code: 'BKP-01',
        codeNormalized: 'bkp-01',
        type: 'NORMAL',
        examTrack: 'JEE',
      },
    });
    await h.prisma.batchCourse.create({ data: { batchId: batch.id, courseId: course.id } });
    await h.prisma.enrolment.create({
      data: { studentUserId: stu.id, batchId: batch.id, status: 'ACTIVE' },
    });

    const tokenAdmin = await loginAs(admin.loginId);
    const tokenManager = await loginAs(manager.loginId);

    await request(h.app)
      .put(`/api/v1/admin/courses/${course.id}/fee-plan`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        totalFeePaise: 1_000_000,
        instalmentCount: 2,
        dueDayOfMonth: 10,
      })
      .expect(200);

    const accRes = await request(h.app)
      .post('/api/v1/admin/fees/accounts')
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({
        studentUserId: stu.id,
        courseId: course.id,
        startMonth: '2026-11',
      })
      .expect(201);
    const accountId = accRes.body.data.id as string;

    const pay1Res = await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments?todayIst=2026-11-24`)
      .set('Authorization', `Bearer ${tokenManager}`)
      .send({
        amountPaise: 600_000,
        method: 'UPI',
        paymentDate: '2026-11-24',
        reference: 'UPI-BKP-1',
      })
      .expect(201);
    const pay1Id = pay1Res.body.data.paymentEntryId as string;

    await request(h.app)
      .post(`/api/v1/fees/accounts/${accountId}/payments?todayIst=2026-11-24`)
      .set('Authorization', `Bearer ${tokenManager}`)
      .send({
        amountPaise: 250_000,
        method: 'CASH',
        paymentDate: '2026-11-24',
        reference: 'CASH-BKP-2',
      })
      .expect(201);

    // Reverse payment 1 so we have both PAYMENT (+allocations) and REVERSAL (-allocations) in the dump
    await request(h.app)
      .post(`/api/v1/admin/fees/payments/${pay1Id}/reverse?todayIst=2026-11-24`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .send({ reason: 'Wrong UPI reference entered during backup test' })
      .expect(200);

    // Capture source counts and ledger/allocation sums before backup
    const srcCounts = {
      users: await h.prisma.user.count(),
      courses: await h.prisma.course.count(),
      batches: await h.prisma.batch.count(),
      feeAccounts: await h.prisma.feeAccount.count(),
      feeInstalments: await h.prisma.feeInstalment.count(),
      feeLedgerEntries: await h.prisma.feeLedgerEntry.count(),
      feeAllocations: await h.prisma.feePaymentAllocation.count(),
      feeReceipts: await h.prisma.feeReceipt.count(),
      auditLogs: await h.prisma.auditLog.count(),
    };
    const srcLedgerRows = await h.prisma.feeLedgerEntry.findMany({
      orderBy: { createdAt: 'asc' },
    });
    const srcNetPaidPaise = srcLedgerRows.reduce(
      (sum, row) => sum + (row.kind === 'PAYMENT' ? row.amountPaise : -row.amountPaise),
      0,
    );
    const srcAllocSum = await h.prisma.feePaymentAllocation.aggregate({
      _sum: { allocatedPaise: true },
    });
    expect(srcNetPaidPaise).toBe(250_000);
    expect(srcAllocSum._sum.allocatedPaise).toBe(250_000);

    // 2. Test 14-daily + 8-weekly retention pruning in a temporary directory
    const tempBackupDir = join(tmpdir(), `coachingos-bkp-test-${Date.now()}`);
    mkdirSync(tempBackupDir, { recursive: true });

    try {
      // Create 14 daily backups (Nov 11..24) + 12 older backups spanning 10 distinct weeks (with intra-week duplicates)
      const syntheticDates = [
        // 14 daily dates (Nov 11..24, 2026)
        '2026-11-24_020000',
        '2026-11-23_020000',
        '2026-11-22_020000',
        '2026-11-21_020000',
        '2026-11-20_020000',
        '2026-11-19_020000',
        '2026-11-18_020000',
        '2026-11-17_020000',
        '2026-11-16_020000',
        '2026-11-15_020000',
        '2026-11-14_020000',
        '2026-11-13_020000',
        '2026-11-12_020000',
        '2026-11-11_020000',
        // Older backups across 10 weeks before Nov 11 (only 8 weekly snapshots should survive)
        '2026-11-08_020000',
        '2026-11-07_020000', // duplicate in same ISO week as Nov 08 -> must be pruned
        '2026-11-01_020000',
        '2026-10-25_020000',
        '2026-10-18_020000',
        '2026-10-11_020000',
        '2026-10-04_020000',
        '2026-09-27_020000',
        '2026-09-20_020000',
        '2026-09-13_020000', // 9th week -> must be pruned
        '2026-09-06_020000', // 10th week -> must be pruned
      ];
      for (const ts of syntheticDates) {
        writeFileSync(join(tempBackupDir, `coachingos_backup_${ts}.sql.gz`), 'synthetic-gz');
      }

      const retentionRes = pruneBackupsWithRetention(tempBackupDir, {
        keepDaily: 14,
        keepWeekly: 8,
      });
      expect(retentionRes.keptDaily).toHaveLength(14);
      expect(retentionRes.keptWeekly).toHaveLength(8);
      expect(retentionRes.prunedFiles).toHaveLength(3); // Nov 07 duplicate + Sep 13 + Sep 06

      // Clear synthetic files before running the real pg_dump backup
      for (const f of [...retentionRes.keptDaily, ...retentionRes.keptWeekly]) {
        rmSync(join(tempBackupDir, f), { force: true });
      }

      // 3. Create a real compressed PostgreSQL dump of coachingos_test
      const bkpRes = await createCompressedBackup({
        databaseUrl: h.env.DATABASE_URL,
        backupDir: tempBackupDir,
        now: new Date('2026-11-24T02:00:00Z'),
      });
      expect(existsSync(bkpRes.createdFile)).toBe(true);

      // 4. Create temporary database coachingos_restore_verify and restore the dump into it
      const psqlBin = resolvePgBin('psql');
      const adminDbUrl = h.env.DATABASE_URL
        .replace(/\/coachingos_test(\?.*)?$/, '/postgres');
      const verifyDbName = 'coachingos_restore_verify';
      const verifyDbUrl = h.env.DATABASE_URL.replace(
        /\/coachingos_test(\?.*)?$/,
        `/${verifyDbName}?schema=public`,
      );

      execFileSync(
        psqlBin,
        [
          '--dbname',
          adminDbUrl,
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          `DROP DATABASE IF EXISTS "${verifyDbName}" WITH (FORCE);`,
          '-c',
          `CREATE DATABASE "${verifyDbName}";`,
        ],
        { stdio: 'pipe' },
      );

      let verifyPrisma: PrismaClient | null = null;
      try {
        await restoreCompressedBackup({
          backupFileGz: bkpRes.createdFile,
          targetDatabaseUrl: verifyDbUrl,
        });

        verifyPrisma = new PrismaClient({
          datasources: { db: { url: verifyDbUrl } },
        });

        // Verify row counts match 100%
        const restoredCounts = {
          users: await verifyPrisma.user.count(),
          courses: await verifyPrisma.course.count(),
          batches: await verifyPrisma.batch.count(),
          feeAccounts: await verifyPrisma.feeAccount.count(),
          feeInstalments: await verifyPrisma.feeInstalment.count(),
          feeLedgerEntries: await verifyPrisma.feeLedgerEntry.count(),
          feeAllocations: await verifyPrisma.feePaymentAllocation.count(),
          feeReceipts: await verifyPrisma.feeReceipt.count(),
          auditLogs: await verifyPrisma.auditLog.count(),
        };
        expect(restoredCounts).toEqual(srcCounts);

        // Verify ledger net paid & allocation totals match 100%
        const restoredLedgerRows = await verifyPrisma.feeLedgerEntry.findMany({
          orderBy: { createdAt: 'asc' },
        });
        const restoredNetPaidPaise = restoredLedgerRows.reduce(
          (sum, row) => sum + (row.kind === 'PAYMENT' ? row.amountPaise : -row.amountPaise),
          0,
        );
        const restoredAllocSum = await verifyPrisma.feePaymentAllocation.aggregate({
          _sum: { allocatedPaise: true },
        });
        expect(restoredNetPaidPaise).toBe(srcNetPaidPaise);
        expect(restoredAllocSum._sum.allocatedPaise).toBe(srcAllocSum._sum.allocatedPaise);

        // Verify all 3 append-only triggers exist in pg_trigger on the restored database
        const triggers = await verifyPrisma.$queryRaw<Array<{ tgname: string }>>`
          SELECT tgname
          FROM pg_trigger
          WHERE tgname IN (
            'audit_log_immutable',
            'fee_ledger_entry_immutable',
            'fee_payment_allocation_immutable'
          )
          ORDER BY tgname ASC
        `;
        expect(triggers.map((t) => t.tgname)).toEqual([
          'audit_log_immutable',
          'fee_ledger_entry_immutable',
          'fee_payment_allocation_immutable',
        ]);

        // Verify each append-only trigger actively blocks UPDATE and DELETE in the restored database
        await expect(
          verifyPrisma.$executeRaw`UPDATE "AuditLog" SET "action" = 'TAMPERED'`,
        ).rejects.toThrow(/append-only/i);
        await expect(
          verifyPrisma.$executeRaw`DELETE FROM "AuditLog"`,
        ).rejects.toThrow(/append-only/i);

        await expect(
          verifyPrisma.$executeRaw`UPDATE "FeeLedgerEntry" SET "amountPaise" = 1`,
        ).rejects.toThrow(/append-only/i);
        await expect(
          verifyPrisma.$executeRaw`DELETE FROM "FeeLedgerEntry"`,
        ).rejects.toThrow(/append-only/i);

        await expect(
          verifyPrisma.$executeRaw`UPDATE "FeePaymentAllocation" SET "allocatedPaise" = 1`,
        ).rejects.toThrow(/append-only/i);
        await expect(
          verifyPrisma.$executeRaw`DELETE FROM "FeePaymentAllocation"`,
        ).rejects.toThrow(/append-only/i);
      } finally {
        if (verifyPrisma) {
          await verifyPrisma.$disconnect();
        }
        execFileSync(
          psqlBin,
          [
            '--dbname',
            adminDbUrl,
            '-v',
            'ON_ERROR_STOP=1',
            '-c',
            `DROP DATABASE IF EXISTS "${verifyDbName}" WITH (FORCE);`,
          ],
          { stdio: 'pipe' },
        );
      }
    } finally {
      rmSync(tempBackupDir, { recursive: true, force: true });
    }
  });

  it('2. Demo Seed Safety Guardrails: refuses to run when NODE_ENV=production or when the database already contains users, and seeds sample staging data only on an empty non-production database', async () => {
    // A. Refuses when NODE_ENV=production even on an empty database
    await expect(
      runDemoSeed({ nodeEnv: 'production', prisma: h.prisma }),
    ).rejects.toThrow(/DEMO_SEED_REFUSED_IN_PRODUCTION/);
    expect(await h.prisma.user.count()).toBe(0);

    // B. Succeeds on an empty database when NODE_ENV=development
    const seeded = await runDemoSeed({ nodeEnv: 'development', prisma: h.prisma });
    expect(seeded.adminLoginId).toBe('DEMO-ADMIN');
    expect(seeded.managerLoginId).toBe('DEMO-MGR-01');
    expect(seeded.teacherLoginIds).toEqual(['DEMO-TCH-101', 'DEMO-TCH-102']);
    expect(seeded.studentLoginIds).toEqual(['DEMO-STU-1001', 'DEMO-STU-1002']);
    expect(await h.prisma.user.count()).toBe(6);

    // C. Refuses to run a second time when the database already contains users
    await expect(
      runDemoSeed({ nodeEnv: 'development', prisma: h.prisma }),
    ).rejects.toThrow(/DEMO_SEED_REFUSED_NON_EMPTY_DB/);
    expect(await h.prisma.user.count()).toBe(6);
  });
});
