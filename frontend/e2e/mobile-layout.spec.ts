import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const e2eDir = dirname(fileURLToPath(import.meta.url));
const frontendRoot = resolve(e2eDir, '..');
const backendRoot = resolve(e2eDir, '../../backend');
const screenshotDir = resolve(frontendRoot, 'test-results/mobile');
const e2eDbUrl =
  process.env.E2E_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_e2e?schema=public';

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
] as const;

interface LayoutViolation {
  kind: 'horizontal-scroll' | 'tap-target-height' | 'right-overflow' | 'header-wrap' | 'nav-wrap';
  detail: string;
}

async function auditMobileLayout(
  page: Page,
  viewport: { width: number; height: number },
  routeSlug: string,
  studentTag: string,
) {
  await page.setViewportSize(viewport);
  // Allow layout and media queries to settle after viewport resize
  await page.waitForTimeout(80);

  const violations = await page.evaluate((vw) => {
    const issues: Array<{
      kind: 'horizontal-scroll' | 'tap-target-height' | 'right-overflow' | 'header-wrap' | 'nav-wrap';
      detail: string;
    }> = [];

    const docEl = document.documentElement;
    const clientWidth = docEl.clientWidth;
    const scrollWidth = docEl.scrollWidth;

    // (1) No horizontal scroll
    if (scrollWidth > clientWidth) {
      issues.push({
        kind: 'horizontal-scroll',
        detail: `scrollWidth (${scrollWidth}) > clientWidth (${clientWidth}) at ${vw}px`,
      });
    }

    const isVisible = (el: Element): boolean => {
      const style = window.getComputedStyle(el);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number(style.opacity) === 0
      ) {
        return false;
      }
      if (el.classList.contains('sr-only')) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const describeEl = (el: Element): string => {
      const tag = el.tagName.toLowerCase();
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const aria = el.getAttribute('aria-label') ?? '';
      const id = el.getAttribute('id') ?? '';
      return `<${tag}${id ? `#${id}` : ''}${aria ? ` aria="${aria}"` : ''}> "${text}"`;
    };

    // (2a) Every visible button, link, and input/select/textarea is at least 44 px high
    const interactiveEls = Array.from(
      document.querySelectorAll('button, a[href], input, select, textarea'),
    );
    for (const el of interactiveEls) {
      if (!isVisible(el)) continue;
      if (el instanceof HTMLInputElement && el.type === 'hidden') continue;

      // For radio/checkbox inputs wrapped in a clickable label, measure the label tap target if bigger,
      // otherwise measure the element itself
      let targetEl: Element = el;
      if (
        el instanceof HTMLInputElement &&
        (el.type === 'radio' || el.type === 'checkbox') &&
        el.closest('label')
      ) {
        targetEl = el.closest('label')!;
      }

      const rect = targetEl.getBoundingClientRect();
      if (Math.round(rect.height) < 44) {
        issues.push({
          kind: 'tap-target-height',
          detail: `${describeEl(targetEl)} height=${rect.height.toFixed(1)}px (< 44px)`,
        });
      }
    }

    // (2b) No visible element extends beyond the viewport on the right
    // (Skip elements inside an intentional horizontal scroll container with overflow-x: auto/scroll)
    const allEls = Array.from(document.body.querySelectorAll('*'));
    for (const el of allEls) {
      if (!isVisible(el)) continue;
      const rect = el.getBoundingClientRect();
      if (Math.floor(rect.right) > clientWidth + 1) {
        let insideScrollable = false;
        let parent = el.parentElement;
        while (parent && parent !== document.body) {
          const ps = window.getComputedStyle(parent);
          if (ps.overflowX === 'auto' || ps.overflowX === 'scroll' || ps.overflowX === 'hidden') {
            const pRect = parent.getBoundingClientRect();
            if (Math.floor(pRect.right) <= clientWidth + 1) {
              insideScrollable = true;
              break;
            }
          }
          parent = parent.parentElement;
        }
        if (!insideScrollable) {
          issues.push({
            kind: 'right-overflow',
            detail: `${describeEl(el)} right=${rect.right.toFixed(1)}px > clientWidth=${clientWidth}px`,
          });
        }
      }
    }

    // (3a) Header stays on one row (height <= single-row height ~68px, and brand + actions on same row)
    const shellHeader = document.querySelector('body > div header, #root > div > header');
    if (shellHeader && isVisible(shellHeader)) {
      const hRect = shellHeader.getBoundingClientRect();
      if (hRect.height > 68) {
        issues.push({
          kind: 'header-wrap',
          detail: `StudentShell header height=${hRect.height.toFixed(1)}px (> 68px single-row max)`,
        });
      }
      const headerRow = shellHeader.firstElementChild;
      if (headerRow && headerRow.children.length >= 2) {
        const leftRect = headerRow.children[0]!.getBoundingClientRect();
        const rightRect = headerRow.children[1]!.getBoundingClientRect();
        const leftMidY = leftRect.top + leftRect.height / 2;
        const rightMidY = rightRect.top + rightRect.height / 2;
        if (Math.abs(leftMidY - rightMidY) > 14) {
          issues.push({
            kind: 'header-wrap',
            detail: `Header left/right blocks wrapped onto different rows (midY diff=${Math.abs(leftMidY - rightMidY).toFixed(1)}px)`,
          });
        }
      }
    }

    // (3b) Bottom nav labels are on one line
    const bottomNav = document.querySelector('nav[aria-label="Student navigation"]');
    if (bottomNav && isVisible(bottomNav)) {
      const navLinks = Array.from(bottomNav.querySelectorAll('a'));
      const firstTop = navLinks[0]?.getBoundingClientRect().top ?? 0;
      for (const link of navLinks) {
        const lRect = link.getBoundingClientRect();
        if (Math.abs(lRect.top - firstTop) > 4) {
          issues.push({
            kind: 'nav-wrap',
            detail: `Bottom nav item "${link.textContent?.trim()}" wrapped onto a new row`,
          });
        }
        const labelSpan = link.querySelector('span') ?? link;
        const style = window.getComputedStyle(labelSpan);
        const lineHeight = parseFloat(style.lineHeight) || 18;
        const spanRect = labelSpan.getBoundingClientRect();
        if (spanRect.height > lineHeight * 1.6) {
          issues.push({
            kind: 'nav-wrap',
            detail: `Bottom nav label "${labelSpan.textContent?.trim()}" wrapped onto multiple lines (height=${spanRect.height.toFixed(1)}px, lineHeight=${lineHeight.toFixed(1)}px)`,
          });
        }
      }
    }

    return issues;
  }, viewport.width);

  const screenshotPath = resolve(
    screenshotDir,
    `${studentTag}-${routeSlug}-${viewport.width}x${viewport.height}.png`,
  );
  await page.screenshot({ path: screenshotPath, fullPage: true });

  return violations.map(
    (v: LayoutViolation) =>
      `[${studentTag} | ${routeSlug} | ${viewport.width}x${viewport.height}] (${v.kind}) ${v.detail}`,
  );
}

test.describe('Student Mobile Layout Regression (320x640, 360x740, 390x844)', () => {
  test.beforeAll(() => {
    mkdirSync(screenshotDir, { recursive: true });

    // 1. Reset E2E DB and run the official demo seed (`DEMO-STU-1001` Ranker, `DEMO-STU-1002` Normal)
    execFileSync(
      'npx',
      ['prisma', 'db', 'execute', '--schema', '../prisma/schema.prisma', '--stdin'],
      {
        cwd: backendRoot,
        env: { ...process.env, DATABASE_URL: e2eDbUrl },
        input:
          'TRUNCATE TABLE "DeletedLoginId", "Notification", "FeedbackFormLink", "RankerTaskHistory", "RankerPlanTask", "RankerCheckInTopic", "RankerWeeklyCheckIn", "RankerRecommendation", "FeeReminder", "FeeReceipt", "FeeReceiptCounter", "FeePaymentAllocation", "FeeLedgerEntry", "FeeInstalment", "FeeAccount", "CourseFeePlan", "InstituteSettings", "SubjectiveGrade", "SubjectiveAnswerPhoto", "AssessmentAnswer", "AssessmentAttempt", "AssessmentReattemptGrant", "AssessmentQuestion", "Assessment", "AttendanceCorrection", "AttendanceRecord", "ClassJoin", "RecordedLecture", "StudyMaterial", "ClassSession", "Enrolment", "BatchTeacher", "BatchCourse", "Batch", "Course", "StudentProfile", "TeacherProfile", "Subject", "RefreshToken", "Session", "User", "AuditLog" RESTART IDENTITY CASCADE;',
        shell: true,
      },
    );

    execFileSync('npx', ['tsx', 'src/scripts/seed-demo.ts'], {
      cwd: backendRoot,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        APP_ENV: 'development',
        DATABASE_URL: e2eDbUrl,
        REDIS_URL: process.env.E2E_REDIS_URL ?? 'redis://localhost:6380/2',
        JWT_ACCESS_SECRET: 'e2e-only-jwt-secret-key-at-least-32-chars-long-99887766',
        CLIENT_ORIGIN: 'http://localhost:5173',
      },
      shell: true,
    });

    // 2. Clear mustChangePassword on the two demo students and seed published open assessments,
    // fee accounts/receipts, study materials, and notifications so every Student screen has rich content
    const setupSql = `
      UPDATE "User"
      SET "mustChangePassword" = false
      WHERE "loginIdNormalized" IN ('demo-stu-1001', 'demo-stu-1002');

      -- Published open MCQ Test for Ranker/JEE student (DEMO-STU-1001 in DEMO-JEE-12A)
      INSERT INTO "Assessment" (
        "id", "batchId", "courseId", "createdById", "type", "title", "description",
        "status", "startAt", "endAt", "durationMinutes", "graceMinutes",
        "marksPerCorrect", "negativeMarkingEnabled", "negativeMarksPerWrong",
        "resultsPublished", "createdAt", "updatedAt"
      )
      SELECT
        '11111111-1111-4111-8111-111111111101',
        b."id",
        c."id",
        u."id",
        'TEST',
        'Electrochemistry Weekly Test 1',
        'Mobile layout regression open MCQ test',
        'PUBLISHED',
        NOW() - INTERVAL '10 minutes',
        NOW() + INTERVAL '50 minutes',
        60,
        15,
        4,
        true,
        1,
        false,
        NOW(),
        NOW()
      FROM "Batch" b
      JOIN "BatchCourse" bc ON bc."batchId" = b."id"
      JOIN "Course" c ON c."id" = bc."courseId"
      JOIN "User" u ON u."loginIdNormalized" = 'demo-tch-101'
      WHERE b."codeNormalized" = 'demo-jee-12a'
      LIMIT 1;

      INSERT INTO "AssessmentQuestion" (
        "id", "assessmentId", "orderIndex", "prompt", "options", "correctOptionIndex", "marks", "createdAt", "updatedAt"
      ) VALUES
      (
        '11111111-1111-4111-8111-111111111201',
        '11111111-1111-4111-8111-111111111101',
        1,
        'Which expression gives the standard EMF of a galvanic cell at 298 K?',
        '["E°cell = E°cathode - E°anode", "E°cell = E°anode - E°cathode", "E°cell = E°cathode + E°anode", "E°cell = 0"]'::jsonb,
        0,
        4,
        NOW(),
        NOW()
      ),
      (
        '11111111-1111-4111-8111-111111111202',
        '11111111-1111-4111-8111-111111111101',
        2,
        'What is the unit of molar conductivity (Λm)?',
        '["S cm² mol⁻¹", "S cm⁻¹", "Ω cm", "mol L⁻¹"]'::jsonb,
        0,
        4,
        NOW(),
        NOW()
      );

      -- Published open MCQ Test for Normal student (DEMO-STU-1002 in DEMO-BRD-12B)
      INSERT INTO "Assessment" (
        "id", "batchId", "courseId", "createdById", "type", "title", "description",
        "status", "startAt", "endAt", "durationMinutes", "graceMinutes",
        "marksPerCorrect", "negativeMarkingEnabled", "negativeMarksPerWrong",
        "resultsPublished", "createdAt", "updatedAt"
      )
      SELECT
        '22222222-2222-4222-8222-222222222101',
        b."id",
        c."id",
        u."id",
        'TEST',
        'CBSE Boards Solutions Chapter Test',
        'Mobile layout regression open Boards test',
        'PUBLISHED',
        NOW() - INTERVAL '10 minutes',
        NOW() + INTERVAL '50 minutes',
        60,
        15,
        4,
        false,
        0,
        false,
        NOW(),
        NOW()
      FROM "Batch" b
      JOIN "BatchCourse" bc ON bc."batchId" = b."id"
      JOIN "Course" c ON c."id" = bc."courseId"
      JOIN "User" u ON u."loginIdNormalized" = 'demo-tch-102'
      WHERE b."codeNormalized" = 'demo-brd-12b'
      LIMIT 1;

      INSERT INTO "AssessmentQuestion" (
        "id", "assessmentId", "orderIndex", "prompt", "options", "correctOptionIndex", "marks", "createdAt", "updatedAt"
      ) VALUES
      (
        '22222222-2222-4222-8222-222222222201',
        '22222222-2222-4222-8222-222222222101',
        1,
        'Which concentration term is independent of temperature?',
        '["Molality", "Molarity", "Normality", "Formality"]'::jsonb,
        0,
        4,
        NOW(),
        NOW()
      );

      -- FeeAccount, Instalment, Payment & Receipt for DEMO-STU-1001 and DEMO-STU-1002
      INSERT INTO "FeeAccount" (
        "id", "studentUserId", "courseId", "startMonth", "totalFeePaise", "instalmentCount", "dueDayOfMonth", "createdById", "createdAt", "updatedAt"
      )
      SELECT
        '33333333-3333-4333-8333-333333333101',
        s."id",
        c."id",
        '2026-11',
        1500000,
        2,
        10,
        a."id",
        NOW(),
        NOW()
      FROM "User" s, "Course" c, "User" a
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
        AND c."title" LIKE '%JEE%'
        AND a."loginIdNormalized" = 'demo-admin'
      LIMIT 1;

      INSERT INTO "FeeInstalment" (
        "id", "feeAccountId", "instalmentNumber", "dueDate", "amountPaise", "createdAt", "updatedAt"
      ) VALUES
      ('33333333-3333-4333-8333-333333333201', '33333333-3333-4333-8333-333333333101', 1, '2026-11-10', 750000, NOW(), NOW()),
      ('33333333-3333-4333-8333-333333333202', '33333333-3333-4333-8333-333333333101', 2, '2026-12-10', 750000, NOW(), NOW());

      INSERT INTO "FeeLedgerEntry" (
        "id", "feeAccountId", "kind", "amountPaise", "method", "paymentDate", "balanceAfterPaise",
        "actorUserId", "actorRole", "actorName", "actorLoginId", "createdAt"
      )
      SELECT
        '33333333-3333-4333-8333-333333333301',
        '33333333-3333-4333-8333-333333333101',
        'PAYMENT',
        750000,
        'UPI',
        '2026-11-10',
        750000,
        a."id",
        'ADMIN',
        a."name",
        a."loginId",
        NOW()
      FROM "User" a
      WHERE a."loginIdNormalized" = 'demo-admin'
      LIMIT 1;

      INSERT INTO "FeePaymentAllocation" (
        "id", "ledgerEntryId", "instalmentId", "allocatedPaise", "createdAt"
      ) VALUES (
        '33333333-3333-4333-8333-333333333351',
        '33333333-3333-4333-8333-333333333301',
        '33333333-3333-4333-8333-333333333201',
        750000,
        NOW()
      );

      INSERT INTO "FeeReceipt" (
        "id", "receiptNumber", "financialYear", "sequenceNumber", "feeAccountId", "paymentEntryId",
        "status", "studentName", "studentLoginId", "courseTitle", "amountPaise", "method",
        "paymentDate", "balanceAfterPaise", "receivedByName", "receivedByLoginId", "receivedByRole", "createdAt"
      ) VALUES (
        '33333333-3333-4333-8333-333333333401',
        'CP/2026-27/0001',
        '2026-27',
        1,
        '33333333-3333-4333-8333-333333333101',
        '33333333-3333-4333-8333-333333333301',
        'ISSUED',
        'Ananya Singh',
        'DEMO-STU-1001',
        'Class 12 JEE Physical & Organic Chemistry',
        750000,
        'UPI',
        '2026-11-10',
        750000,
        'Staging Demo Admin',
        'DEMO-ADMIN',
        'ADMIN',
        NOW()
      );

      -- Notifications for DEMO-STU-1001 and DEMO-STU-1002
      INSERT INTO "Notification" (
        "id", "studentUserId", "batchId", "kind", "title", "body", "link", "reference", "dedupeKey", "createdAt"
      )
      SELECT
        '44444444-4444-4444-8444-444444444101',
        s."id",
        b."id",
        'UPCOMING_CLASS',
        'Upcoming Live Class: Electrochemistry',
        'Electrochemistry — Nernst Equation Live Lecture starts tomorrow.',
        '/student/schedule',
        'demo-cls-1',
        'UPCOMING_CLASS:demo-cls-1',
        NOW()
      FROM "User" s, "Batch" b
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
        AND b."codeNormalized" = 'demo-jee-12a'
      LIMIT 1;

      INSERT INTO "Notification" (
        "id", "studentUserId", "batchId", "kind", "title", "body", "link", "reference", "dedupeKey", "createdAt"
      )
      SELECT
        '44444444-4444-4444-8444-444444444102',
        s."id",
        b."id",
        'UPCOMING_TEST',
        'Upcoming Test: CBSE Boards Solutions Chapter Test',
        'Your chapter test is now open for attempt.',
        '/student/assessments',
        'demo-tst-2',
        'UPCOMING_TEST:demo-tst-2',
        NOW()
      FROM "User" s, "Batch" b
      WHERE s."loginIdNormalized" = 'demo-stu-1002'
        AND b."codeNormalized" = 'demo-brd-12b'
      LIMIT 1;
    `;

    execFileSync(
      'npx',
      ['prisma', 'db', 'execute', '--schema', '../prisma/schema.prisma', '--stdin'],
      {
        cwd: backendRoot,
        env: { ...process.env, DATABASE_URL: e2eDbUrl },
        input: setupSql,
        shell: true,
      },
    );
  });

  test('Normal Student (DEMO-STU-1002) and Ranker Student (DEMO-STU-1001) pass mobile layout, 44px tap-target, single-row header, and single-line bottom nav assertions across every route at 320x640, 360x740, and 390x844', async ({
    browser,
  }) => {
    const allFailures: string[] = [];
    const checkAllViewports = async (page: Page, routeSlug: string, studentTag: string) => {
      for (const vp of VIEWPORTS) {
        const errs = await auditMobileLayout(page, vp, routeSlug, studentTag);
        allFailures.push(...errs);
      }
    };

    // =========================================================================
    // 1. NORMAL STUDENT (DEMO-STU-1002 — Rohan Mishra)
    // =========================================================================
    const normalContext = await browser.newContext({
      viewport: { width: 360, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    const normalPage = await normalContext.newPage();

    await normalPage.goto('/sign-in');
    await normalPage.getByLabel(/id \(student id \/ teacher id \/ username\)/i).fill('DEMO-STU-1002');
    await normalPage.getByLabel(/^password$/i).fill('Demo#Pass99');
    await normalPage.getByRole('button', { name: /sign in/i }).click();
    await expect(
      normalPage.getByRole('heading', { name: /welcome to your learning space/i }),
    ).toBeVisible();

    // Route 1: Home (/student)
    await checkAllViewports(normalPage, 'home', 'normal');

    // Route 2: Courses (/student/courses)
    await normalPage.goto('/student/courses');
    await expect(normalPage.getByRole('heading', { name: /my courses & batches/i })).toBeVisible();
    await checkAllViewports(normalPage, 'courses', 'normal');

    // Route 3: Schedule & Notes (/student/schedule)
    await normalPage.goto('/student/schedule');
    await expect(
      normalPage.getByRole('heading', {
        name: /class schedule, study material & recorded lectures/i,
      }),
    ).toBeVisible();
    await checkAllViewports(normalPage, 'schedule', 'normal');

    // Route 4: Tests & Quizzes list (/student/assessments)
    await normalPage.goto('/student/assessments');
    await expect(normalPage.getByRole('heading', { name: /tests & quizzes/i })).toBeVisible();
    await expect(normalPage.getByText('CBSE Boards Solutions Chapter Test')).toBeVisible();
    await checkAllViewports(normalPage, 'assessments-list', 'normal');

    // Route 5: Open Test Attempt on /student/assessments
    await normalPage.getByRole('button', { name: /start assessment/i }).click();
    await expect(
      normalPage.getByRole('button', { name: /submit assessment/i }),
    ).toBeVisible();
    await checkAllViewports(normalPage, 'assessment-attempt', 'normal');

    // Route 6: Fees & Receipts (/student/fees)
    await normalPage.goto('/student/fees');
    await expect(normalPage.getByRole('heading', { name: /my fees & receipts/i })).toBeVisible();
    await checkAllViewports(normalPage, 'fees', 'normal');

    // Route 7: Notifications (/student/notifications)
    await normalPage.goto('/student/notifications');
    await expect(normalPage.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await checkAllViewports(normalPage, 'notifications', 'normal');

    // Route 8: Profile (/student/profile)
    await normalPage.goto('/student/profile');
    await expect(normalPage.getByRole('heading', { name: /my profile/i })).toBeVisible();
    await checkAllViewports(normalPage, 'profile', 'normal');

    await normalContext.close();

    // =========================================================================
    // 2. RANKER STUDENT (DEMO-STU-1001 — Ananya Singh)
    // =========================================================================
    const rankerContext = await browser.newContext({
      viewport: { width: 360, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    const rankerPage = await rankerContext.newPage();

    await rankerPage.goto('/sign-in');
    await rankerPage.getByLabel(/id \(student id \/ teacher id \/ username\)/i).fill('DEMO-STU-1001');
    await rankerPage.getByLabel(/^password$/i).fill('Demo#Pass99');
    await rankerPage.getByRole('button', { name: /sign in/i }).click();
    await expect(
      rankerPage.getByRole('heading', { name: /welcome to your learning space/i }),
    ).toBeVisible();
    await expect(
      rankerPage.getByTestId('welcome-quick-tiles').getByRole('link', { name: 'Planner' }),
    ).toBeVisible();

    // Route 1: Home (/student) with 4 tiles + 5 bottom nav items
    await checkAllViewports(rankerPage, 'home', 'ranker');

    // Route 2: Courses (/student/courses)
    await rankerPage.goto('/student/courses');
    await expect(rankerPage.getByRole('heading', { name: /my courses & batches/i })).toBeVisible();
    await checkAllViewports(rankerPage, 'courses', 'ranker');

    // Route 3: Schedule & Notes (/student/schedule)
    await rankerPage.goto('/student/schedule');
    await expect(
      rankerPage.getByRole('heading', {
        name: /class schedule, study material & recorded lectures/i,
      }),
    ).toBeVisible();
    await checkAllViewports(rankerPage, 'schedule', 'ranker');

    // Route 4: Tests & Quizzes list (/student/assessments)
    await rankerPage.goto('/student/assessments');
    await expect(rankerPage.getByRole('heading', { name: /tests & quizzes/i })).toBeVisible();
    await expect(rankerPage.getByText('Electrochemistry Weekly Test 1')).toBeVisible();
    await checkAllViewports(rankerPage, 'assessments-list', 'ranker');

    // Route 5: Open Test Attempt on /student/assessments
    await rankerPage.getByRole('button', { name: /start assessment/i }).click();
    await expect(
      rankerPage.getByRole('button', { name: /submit assessment/i }),
    ).toBeVisible();
    await checkAllViewports(rankerPage, 'assessment-attempt', 'ranker');

    // Route 6: Fees & Receipts (/student/fees) with fee account, instalments, and receipt button
    await rankerPage.goto('/student/fees');
    await expect(rankerPage.getByRole('heading', { name: /my fees & receipts/i })).toBeVisible();
    await expect(
      rankerPage.getByRole('button', { name: /view \/ print receipt/i }),
    ).toBeVisible();
    await checkAllViewports(rankerPage, 'fees', 'ranker');

    // Route 7: Notifications (/student/notifications)
    await rankerPage.goto('/student/notifications');
    await expect(rankerPage.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await checkAllViewports(rankerPage, 'notifications', 'ranker');

    // Route 8: Profile (/student/profile)
    await rankerPage.goto('/student/profile');
    await expect(rankerPage.getByRole('heading', { name: /my profile/i })).toBeVisible();
    await checkAllViewports(rankerPage, 'profile', 'ranker');

    // Route 9a: Planner Check-in Form (/student/planner)
    await rankerPage.goto('/student/planner');
    await expect(
      rankerPage.getByRole('heading', { name: /weekly study planner/i }),
    ).toBeVisible();
    await checkAllViewports(rankerPage, 'planner-checkin', 'ranker');

    // Route 9b: Planner Generated Plan & Tasks (/student/planner after submitting check-in)
    for (const dayName of [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]) {
      await rankerPage.getByLabel(dayName).fill('2');
    }
    await rankerPage
      .getByPlaceholder(/topic 1 \(e\.g\. electrochemistry\)/i)
      .fill('Electrochemistry & Nernst Equation');
    await rankerPage
      .getByRole('button', { name: /submit weekly check-in & generate plan/i })
      .click();
    await expect(rankerPage.getByTestId('overall-completion-pct')).toBeVisible();
    await checkAllViewports(rankerPage, 'planner-plan', 'ranker');

    await rankerContext.close();

    expect(
      allFailures,
      `Found ${allFailures.length} mobile layout violation(s):\n${allFailures.join('\n')}`,
    ).toEqual([]);
  });
});
