import { PrismaClient } from '@prisma/client';
import { EnvError, loadEnv } from '../config/env.js';
import { hashPassword } from '../lib/password.js';
import { AuditAction, writeAudit } from '../modules/audit/audit.service.js';

/**
 * Phase 8B-2 (D-55): Staging-Only Demo Seed (`npm run seed:demo`).
 *
 * SAFETY GUARDRAILS:
 * 1. REFUSES to run when `APP_ENV=production` (or `NODE_ENV=production` without `APP_ENV=staging`).
 * 2. ALLOWS running when `APP_ENV=staging` (even with `NODE_ENV=production`) ONLY when the database has no users.
 * 3. REFUSES to run when the database already contains any real users (`User.count() > 0`).
 */
export function resolveSeedDemoPassword(opts: {
  databaseUrl?: string;
  demoPassword?: string;
}): string {
  const rawPassword = (opts.demoPassword ?? process.env.DEMO_PASSWORD ?? '').trim();
  const dbUrl = (opts.databaseUrl ?? process.env.DATABASE_URL ?? 'postgresql://localhost/coachingos_test').trim();
  let isLocalHost = false;
  try {
    const parsed = new URL(dbUrl);
    const host = parsed.hostname.toLowerCase();
    isLocalHost = host === 'localhost' || host === '127.0.0.1';
  } catch {
    isLocalHost = false;
  }

  if (!isLocalHost) {
    if (!rawPassword || rawPassword === 'Demo#Pass99') {
      throw new Error(
        'DEMO_SEED_PASSWORD_REQUIRED: A staging or non-local database requires a custom DEMO_PASSWORD (default Demo#Pass99 is allowed only on a local database).',
      );
    }
    return rawPassword;
  }

  return rawPassword || 'Demo#Pass99';
}

export async function runDemoSeed(opts: {
  nodeEnv?: string;
  appEnv?: string;
  databaseUrl?: string;
  demoPassword?: string;
  prisma: PrismaClient;
}): Promise<{
  adminLoginId: string;
  managerLoginId: string;
  teacherLoginIds: string[];
  studentLoginIds: string[];
}> {
  const nodeEnv = (opts.nodeEnv ?? process.env.NODE_ENV ?? 'development').trim().toLowerCase();
  const appEnv = (
    opts.appEnv ??
    process.env.APP_ENV ??
    (nodeEnv === 'production' ? 'production' : nodeEnv)
  )
    .trim()
    .toLowerCase();
  if (appEnv === 'production' || (nodeEnv === 'production' && appEnv !== 'staging')) {
    throw new Error(
      'DEMO_SEED_REFUSED_IN_PRODUCTION: seed:demo is strictly for STAGING/DEVELOPMENT environments and refuses to run when APP_ENV=production.',
    );
  }

  const resolvedPassword = resolveSeedDemoPassword({
    databaseUrl: opts.databaseUrl,
    demoPassword: opts.demoPassword,
  });

  const existingUserCount = await opts.prisma.user.count();
  if (existingUserCount > 0) {
    throw new Error(
      `DEMO_SEED_REFUSED_NON_EMPTY_DB: Database already contains ${existingUserCount} user(s). seed:demo refuses to overwrite or mix with existing users.`,
    );
  }

  const defaultPassHash = await hashPassword(resolvedPassword);

  return opts.prisma.$transaction(async (tx) => {
    // 1. Institute Settings
    await tx.instituteSettings.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        instituteName: 'Chemistry Point (Staging Demo)',
        address: 'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
        phone1: '9336366995',
        phone2: '8924078524',
      },
      update: {},
    });

    // 2. Accounts: 1 Admin, 1 Manager, 2 Teachers, 4 Students (mustChangePassword=true for staff/students created by Admin)
    const admin = await tx.user.create({
      data: {
        role: 'ADMIN',
        status: 'ACTIVE',
        loginId: 'DEMO-ADMIN',
        loginIdNormalized: 'demo-admin',
        name: 'Staging Demo Admin',
        passwordHash: defaultPassHash,
        mustChangePassword: false,
      },
    });

    const manager = await tx.user.create({
      data: {
        role: 'MANAGER',
        status: 'ACTIVE',
        loginId: 'DEMO-MGR-01',
        loginIdNormalized: 'demo-mgr-01',
        name: 'Rajesh Verma (Fee Desk)',
        phone: '9876543210',
        passwordHash: defaultPassHash,
        mustChangePassword: true,
        createdById: admin.id,
      },
    });

    const subjectChem = await tx.subject.create({
      data: { name: 'Chemistry', nameNormalized: 'chemistry', status: 'ACTIVE' },
    });

    const teacher1 = await tx.user.create({
      data: {
        role: 'TEACHER',
        status: 'ACTIVE',
        loginId: 'DEMO-TCH-101',
        loginIdNormalized: 'demo-tch-101',
        name: 'Prof. R. K. Gupta',
        phone: '9876500101',
        passwordHash: defaultPassHash,
        mustChangePassword: true,
        createdById: admin.id,
        teacherProfile: {
          create: {
            subjectId: subjectChem.id,
            qualification: 'M.Sc. Physical & Organic Chemistry',
          },
        },
      },
    });

    const teacher2 = await tx.user.create({
      data: {
        role: 'TEACHER',
        status: 'ACTIVE',
        loginId: 'DEMO-TCH-102',
        loginIdNormalized: 'demo-tch-102',
        name: 'Dr. Neha Sharma',
        phone: '9876500102',
        passwordHash: defaultPassHash,
        mustChangePassword: true,
        createdById: admin.id,
        teacherProfile: {
          create: {
            subjectId: subjectChem.id,
            qualification: 'Ph.D. Inorganic Chemistry',
          },
        },
      },
    });

    // 3. Courses & Fee Plan
    const courseJee = await tx.course.create({
      data: {
        title: 'Class 12 JEE Physical & Organic Chemistry',
        subjectId: subjectChem.id,
        description: 'Complete Class 12 JEE Main & Advanced Chemistry syllabus.',
        status: 'ACTIVE',
        createdById: admin.id,
      },
    });

    const courseBoards = await tx.course.create({
      data: {
        title: 'Class 12 CBSE Boards Chemistry',
        subjectId: subjectChem.id,
        description: 'NCERT & board exam answer-writing preparation.',
        status: 'ACTIVE',
        createdById: admin.id,
      },
    });

    await tx.courseFeePlan.create({
      data: {
        courseId: courseJee.id,
        totalFeePaise: 1_500_000, // ₹15,000
        instalmentCount: 3,
        dueDayOfMonth: 10,
        updatedById: admin.id,
      },
    });

    // 4. Batches: 1 Normal JEE Batch, 1 Normal BOARDS Batch, 1 Ranker JEE Batch
    const batchJee = await tx.batch.create({
      data: {
        name: 'Class 12 JEE Target Morning',
        code: 'DEMO-JEE-12A',
        codeNormalized: 'demo-jee-12a',
        type: 'NORMAL',
        examTrack: 'JEE',
        academicYear: '2026-27',
        status: 'ACTIVE',
        createdById: admin.id,
      },
    });

    const batchBoards = await tx.batch.create({
      data: {
        name: 'Class 12 Boards Evening',
        code: 'DEMO-BRD-12B',
        codeNormalized: 'demo-brd-12b',
        type: 'NORMAL',
        examTrack: 'BOARDS',
        academicYear: '2026-27',
        status: 'ACTIVE',
        createdById: admin.id,
      },
    });

    const batchRanker = await tx.batch.create({
      data: {
        name: 'Ranker JEE Elite Batch',
        code: 'DEMO-RNK-01',
        codeNormalized: 'demo-rnk-01',
        type: 'RANKER',
        examTrack: 'JEE',
        academicYear: '2026-27',
        status: 'ACTIVE',
        createdById: admin.id,
      },
    });

    await tx.batchCourse.createMany({
      data: [
        { batchId: batchJee.id, courseId: courseJee.id },
        { batchId: batchBoards.id, courseId: courseBoards.id },
        { batchId: batchRanker.id, courseId: courseJee.id },
      ],
    });

    await tx.batchTeacher.createMany({
      data: [
        { batchId: batchJee.id, teacherUserId: teacher1.id, assignedById: admin.id },
        { batchId: batchBoards.id, teacherUserId: teacher2.id, assignedById: admin.id },
        { batchId: batchRanker.id, teacherUserId: teacher1.id, assignedById: admin.id },
      ],
    });

    // 5. Students & Enrolments
    const stu1 = await tx.user.create({
      data: {
        role: 'STUDENT',
        status: 'ACTIVE',
        loginId: 'DEMO-STU-1001',
        loginIdNormalized: 'demo-stu-1001',
        name: 'Ananya Singh',
        phone: '9123456001',
        passwordHash: defaultPassHash,
        mustChangePassword: true,
        createdById: admin.id,
        studentProfile: {
          create: {
            guardianName: 'V. K. Singh',
            guardianPhone: '9123456901',
          },
        },
      },
    });

    const stu2 = await tx.user.create({
      data: {
        role: 'STUDENT',
        status: 'ACTIVE',
        loginId: 'DEMO-STU-1002',
        loginIdNormalized: 'demo-stu-1002',
        name: 'Rohan Mishra',
        phone: '9123456002',
        passwordHash: defaultPassHash,
        mustChangePassword: true,
        createdById: admin.id,
        studentProfile: {
          create: {
            guardianName: 'S. K. Mishra',
            guardianPhone: '9123456902',
          },
        },
      },
    });

    await tx.enrolment.createMany({
      data: [
        { studentUserId: stu1.id, batchId: batchJee.id, status: 'ACTIVE', assignedById: admin.id },
        { studentUserId: stu1.id, batchId: batchRanker.id, status: 'ACTIVE', assignedById: admin.id },
        { studentUserId: stu2.id, batchId: batchBoards.id, status: 'ACTIVE', assignedById: admin.id },
      ],
    });

    // 6. Sample Scheduled Live Class & Recorded Lecture
    const rawDemoYoutubeId = (process.env.DEMO_YOUTUBE_ID ?? '').trim();
    const demoYoutubeId = /^[A-Za-z0-9_-]{11}$/.test(rawDemoYoutubeId)
      ? rawDemoYoutubeId
      : 'DEMO_VIDEO1';

    const tomorrowStart = new Date(Date.now() + 20 * 3600_000);
    const tomorrowEnd = new Date(tomorrowStart.getTime() + 60 * 60_000);
    await tx.classSession.create({
      data: {
        batchId: batchJee.id,
        courseId: courseJee.id,
        teacherUserId: teacher1.id,
        title: 'Electrochemistry — Nernst Equation Live Lecture',
        classType: 'LIVE',
        status: 'SCHEDULED',
        isPublished: true,
        youtubeVideoId: demoYoutubeId,
        scheduledStart: tomorrowStart,
        scheduledEnd: tomorrowEnd,
        createdById: teacher1.id,
      },
    });

    await tx.recordedLecture.create({
      data: {
        batchId: batchJee.id,
        courseId: courseJee.id,
        uploadedById: teacher1.id,
        title: 'Chemical Kinetics Complete Revision',
        youtubeVideoId: demoYoutubeId,
        durationMinutes: 55,
        isPublished: true,
        publishedAt: new Date(),
      },
    });

    // 7. Sample Active Google Forms Feedback Link
    await tx.feedbackFormLink.create({
      data: {
        title: 'Monthly Chemistry Teaching Feedback Form',
        url: 'https://forms.gle/DemoChemPointFeedback1',
        description: 'Share your monthly feedback on live classes and study sheets.',
        isActive: true,
        createdById: admin.id,
      },
    });

    await writeAudit(
      {
        actor: { type: 'SYSTEM_CLI', id: admin.id, loginId: admin.loginId },
        action: AuditAction.ADMIN_BOOTSTRAPPED,
        entityType: 'System',
        entityId: 'seed:demo',
        after: { environment: appEnv, nodeEnv, seededUsers: 6 },
      },
      tx,
    );

    return {
      adminLoginId: admin.loginId,
      managerLoginId: manager.loginId,
      teacherLoginIds: [teacher1.loginId, teacher2.loginId],
      studentLoginIds: [stu1.loginId, stu2.loginId],
    };
  });
}

// CLI entry point (`npm run seed:demo`)
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('src/scripts/seed-demo.ts')) {
  let env;
  try {
    env = loadEnv();
  } catch (err) {
    if (err instanceof EnvError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  runDemoSeed({
    nodeEnv: env.NODE_ENV,
    appEnv: env.APP_ENV,
    databaseUrl: env.DATABASE_URL,
    demoPassword: process.env.DEMO_PASSWORD,
    prisma,
  })
    .then((res) => {
      console.log('Staging demo seed completed successfully:');
      console.log(`  Admin:    ${res.adminLoginId}`);
      console.log(`  Manager:  ${res.managerLoginId}`);
      console.log(`  Teachers: ${res.teacherLoginIds.join(', ')}`);
      console.log(`  Students: ${res.studentLoginIds.join(', ')}`);
    })
    .catch((err) => {
      console.error('Demo seed refused:', err instanceof Error ? err.message : err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
