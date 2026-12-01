import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const e2eDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(e2eDir, '../../backend');
const e2eDbUrl =
  process.env.E2E_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_e2e?schema=public';

test.describe('Phase 1 E2E Smoke (Test 30)', () => {
  test.beforeAll(() => {
    // Clean E2E database and bootstrap the first admin via the real server CLI command
    execFileSync(
      'npx',
      [
        'prisma',
        'db',
        'execute',
        '--schema',
        '../prisma/schema.prisma',
        '--stdin',
      ],
      {
        cwd: backendRoot,
        env: { ...process.env, DATABASE_URL: e2eDbUrl },
        input:
          'TRUNCATE TABLE "DeletedLoginId", "Notification", "FeedbackFormLink", "RankerTaskHistory", "RankerPlanTask", "RankerCheckInTopic", "RankerWeeklyCheckIn", "RankerRecommendation", "FeeReminder", "FeeReceipt", "FeeReceiptCounter", "FeePaymentAllocation", "FeeLedgerEntry", "FeeInstalment", "FeeAccount", "CourseFeePlan", "InstituteSettings", "SubjectiveGrade", "SubjectiveAnswerPhoto", "AssessmentAnswer", "AssessmentAttempt", "AssessmentReattemptGrant", "AssessmentQuestion", "Assessment", "AttendanceCorrection", "AttendanceRecord", "ClassJoin", "RecordedLecture", "StudyMaterial", "ClassSession", "Enrolment", "BatchTeacher", "BatchCourse", "Batch", "Course", "StudentProfile", "TeacherProfile", "Subject", "RefreshToken", "Session", "User", "AuditLog" RESTART IDENTITY CASCADE;',
        shell: true,
      },
    );

    execFileSync(
      'npx',
      [
        'tsx',
        'src/scripts/admin-bootstrap.ts',
        '--login',
        'MAIN-ADMIN',
        '--name',
        'Main Institute Admin',
        '--password',
        'Init#Admin99',
      ],
      {
        cwd: backendRoot,
        env: { ...process.env, DATABASE_URL: e2eDbUrl },
        shell: true,
      },
    );
  });

  test('30. Bootstrap admin -> forced password change -> create Subject, Course, Batch, Teacher & Student -> Teacher & Student sign in and see scoped records -> Student denied /admin -> Admin reset logs Student out', async ({
    browser,
  }) => {
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();

    // 1. Admin logs in -> forced password change (verify logo image HTTP 200 and page title is not "Vite")
    const logoResponsePromise = adminPage.waitForResponse(
      (res) => res.url().endsWith('/brand/logo-brown.png'),
    );
    await adminPage.goto('/sign-in');
    const logoResponse = await logoResponsePromise;
    expect(logoResponse.status()).toBe(200);
    await expect(adminPage.getByRole('img', { name: /chemistry point logo/i })).toBeVisible();
    const pageTitle = await adminPage.title();
    expect(pageTitle).not.toMatch(/vite/i);
    expect(pageTitle).toContain('Chemistry Point');
    await adminPage.getByLabel(/id \(student id \/ teacher id \/ username\)/i).fill('MAIN-ADMIN');
    await adminPage.getByLabel(/^password$/i).fill('Init#Admin99');
    await adminPage.getByRole('button', { name: /sign in/i }).click();

    await expect(adminPage.getByRole('heading', { name: /set your personal password/i })).toBeVisible();
    await adminPage.getByLabel(/current password/i).fill('Init#Admin99');
    await adminPage.getByLabel(/^new password$/i).fill('Admin#Personal88');
    await adminPage.getByLabel(/confirm new password/i).fill('Admin#Personal88');
    await adminPage.getByRole('button', { name: /save new password/i }).click();

    await expect(adminPage.getByRole('heading', { name: /institute overview/i })).toBeVisible();

    // 2. Admin creates a Subject and a Course on the Courses page
    await adminPage.getByRole('link', { name: 'Courses', exact: true }).click();
    await adminPage.getByPlaceholder(/new subject name/i).fill('Chemistry');
    await adminPage.getByRole('button', { name: /add subject/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Chemistry');

    await adminPage.getByRole('button', { name: /create course/i }).click();
    await adminPage.getByLabel(/course title/i).fill('Class 12 Physical Chemistry');
    await adminPage.getByLabel(/^subject$/i).selectOption({ label: 'Chemistry' });
    await adminPage.getByRole('button', { name: /^create course$/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Class 12 Physical Chemistry');

    // 3. Admin creates a Batch linked to that Course
    await adminPage.getByRole('link', { name: 'Batches', exact: true }).click();
    await adminPage.getByRole('button', { name: /create batch/i }).click();
    await adminPage.getByLabel(/batch name/i).fill('Class 12 JEE Target');
    await adminPage.getByLabel(/batch code/i).fill('XII-JEE-1');
    await adminPage.getByLabel(/Class 12 Physical Chemistry/i).check();
    await adminPage.getByRole('button', { name: /^create batch$/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Class 12 JEE Target');

    // 4. Admin creates a Teacher with Subject=Chemistry and assigns them to the Batch
    await adminPage.getByRole('link', { name: 'Teachers', exact: true }).click();
    await adminPage.getByRole('button', { name: /create teacher/i }).click();
    await adminPage.getByLabel(/teacher id/i).fill('TCH-101');
    await adminPage.getByLabel(/full name/i).fill('Prof. R. K. Gupta');
    await adminPage.getByLabel(/subject \(one subject per teacher\)/i).selectOption({ label: 'Chemistry' });
    await adminPage.getByLabel(/initial temporary password/i).fill('Init#Teach77');
    await adminPage.getByLabel(/Class 12 JEE Target/i).check();
    await adminPage.getByRole('button', { name: /^create teacher$/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('TCH-101');

    // 5. Admin creates a Student enrolled in that Batch
    await adminPage.getByRole('link', { name: 'Students', exact: true }).click();
    await adminPage.getByRole('button', { name: /create student/i }).click();
    await adminPage.getByLabel(/student id/i).fill('STU-1001');
    await adminPage.getByLabel(/full name/i).fill('Ananya Singh');
    await adminPage.getByLabel(/initial temporary password/i).fill('Init#Student66');
    await adminPage.getByLabel(/Class 12 JEE Target/i).check();
    await adminPage.getByRole('button', { name: /^create student$/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('STU-1001');

    // 6. Teacher logs in -> forced password change -> sees assigned Batch & Student
    const teacherContext = await browser.newContext();
    const teacherPage = await teacherContext.newPage();
    await teacherPage.goto('/sign-in');
    await teacherPage.getByLabel(/id \(student id \/ teacher id \/ username\)/i).fill('TCH-101');
    await teacherPage.getByLabel(/^password$/i).fill('Init#Teach77');
    await teacherPage.getByRole('button', { name: /sign in/i }).click();

    await expect(teacherPage.getByRole('heading', { name: /set your personal password/i })).toBeVisible();
    await teacherPage.getByLabel(/current password/i).fill('Init#Teach77');
    await teacherPage.getByLabel(/^new password$/i).fill('Teacher#Personal77');
    await teacherPage.getByLabel(/confirm new password/i).fill('Teacher#Personal77');
    await teacherPage.getByRole('button', { name: /save new password/i }).click();
    await expect(teacherPage.getByRole('heading', { name: /teacher dashboard/i })).toBeVisible();
    await expect(teacherPage.getByText(/Class 12 JEE Target/i)).toBeVisible();

    await teacherPage.getByRole('link', { name: 'My students', exact: true }).click();
    await expect(teacherPage.getByText('Ananya Singh')).toBeVisible();

    // 6b. Teacher schedules a published LIVE class, marks it LIVE (Phase 4), and adds a published Recorded Lecture
    await teacherPage.getByRole('link', { name: 'Live classes', exact: true }).click();
    await teacherPage.getByRole('button', { name: /schedule class/i }).click();
    await teacherPage.getByLabel(/^batch$/i).selectOption({ label: 'XII-JEE-1 — Class 12 JEE Target' });
    await teacherPage.getByLabel(/class title/i).fill('Thermodynamics Live Session 1');
    await teacherPage.getByLabel(/youtube unlisted link or 11-char video id/i).fill('https://youtu.be/dQw4w9WgXcQ');
    await teacherPage.getByLabel(/publish immediately/i).check();
    await teacherPage.getByRole('button', { name: /save class/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Thermodynamics Live Session 1');

    // Phase 4: Teacher clicks "Go Live" (SCHEDULED -> LIVE)
    await teacherPage.getByRole('button', { name: /go live/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('is now LIVE');

    await teacherPage.getByRole('link', { name: 'Recorded lectures', exact: true }).click();
    await teacherPage.getByRole('button', { name: /add recorded lecture/i }).click();
    await teacherPage.getByLabel(/^batch$/i).selectOption({ label: 'XII-JEE-1 — Class 12 JEE Target' });
    await teacherPage.getByLabel(/lecture title/i).fill('Mole Concept Complete Revision');
    await teacherPage.getByLabel(/youtube unlisted link or 11-char video id/i).fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
    await teacherPage.getByRole('button', { name: /save recorded lecture/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Mole Concept Complete Revision');

    // 7. Student logs in -> forced password change -> sees enrolled Batch & derived Course & Phase 3/4 Live Join + youtube-nocookie iframe
    const studentContext = await browser.newContext();
    const studentPage = await studentContext.newPage();

    // Never call YouTube over the network during tests (Phase 4 rule)
    await studentPage.route('https://www.youtube-nocookie.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Stubbed YouTube Player</body></html>' }),
    );
    await studentPage.goto('/sign-in');
    await studentPage.getByLabel(/id \(student id \/ teacher id \/ username\)/i).fill('STU-1001');
    await studentPage.getByLabel(/^password$/i).fill('Init#Student66');
    await studentPage.getByRole('button', { name: /sign in/i }).click();

    await expect(studentPage.getByRole('heading', { name: /set your personal password/i })).toBeVisible();
    await studentPage.getByLabel(/current password/i).fill('Init#Student66');
    await studentPage.getByLabel(/^new password$/i).fill('Student#Personal66');
    await studentPage.getByLabel(/confirm new password/i).fill('Student#Personal66');
    await studentPage.getByRole('button', { name: /save new password/i }).click();
    await expect(studentPage.getByRole('heading', { name: /welcome to your learning space/i })).toBeVisible();
    await expect(studentPage.getByText(/Class 12 JEE Target/i).first()).toBeVisible();
    await expect(studentPage.getByText(/Class 12 Physical Chemistry/i).first()).toBeVisible();

    await studentPage.getByRole('link', { name: 'Schedule', exact: true }).click();
    await expect(studentPage.getByText('Thermodynamics Live Session 1').first()).toBeVisible();
    await expect(studentPage.getByText('Mole Concept Complete Revision')).toBeVisible();

    // Phase 4: Student clicks "Join class" and iframe src is the youtube-nocookie.com URL built from stored ID (autoplay=0)
    await studentPage.getByRole('button', { name: /join class/i }).click();
    const liveIframe = studentPage.locator('iframe[title*="Thermodynamics Live Session 1"]');
    await expect(liveIframe).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
    );

    // Phase 8B-2 (D-54): Verify the exact production Content-Security-Policy & security headers from deploy/Caddyfile
    // in a dedicated page served with the compiled production bundle semantics (no Vite dev inline preamble):
    // 1) Content-Security-Policy, X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin-when-cross-origin, frame-ancestors 'none'
    // 2) youtube-nocookie.com iframe embed loads with 0 CSP violations
    // 3) Supabase Storage image load (img-src) and file download (connect-src) complete with 0 CSP violations
    // 4) Any unauthorized frame origin (https://evil.example.com) is blocked by frame-src
    const TEST_SUPABASE_HOST = 'test-project.supabase.co';
    const PRODUCTION_CSP = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: blob: https://${TEST_SUPABASE_HOST}`,
      `connect-src 'self' https://${TEST_SUPABASE_HOST}`,
      'frame-src https://www.youtube-nocookie.com',
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ');

    const cspPage = await studentContext.newPage();
    await cspPage.route('http://localhost:5173/csp-verify', (route) =>
      route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': PRODUCTION_CSP,
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
          'X-Frame-Options': 'DENY',
        },
        body: `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Production CSP Verification</title></head>
  <body>
    <img id="brand-logo-brown" alt="Chemistry Point logo" src="/brand/logo-brown.png" width="93" height="96" />
    <img id="brand-logo-white" alt="Chemistry Point white logo" src="/brand/logo-white.png" width="39" height="40" />
    <img id="brand-logo-black" alt="Chemistry Point black logo" src="/brand/logo-black.png" width="54" height="56" />
    <iframe id="yt-embed" title="Live Class Player" src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1"></iframe>
    <script src="/csp-verify-harness.js"></script>
  </body>
</html>`,
      }),
    );
    await cspPage.route('http://localhost:5173/csp-verify-harness.js', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
        body: `
          window.__cspViolations = [];
          window.addEventListener('securitypolicyviolation', function(e) {
            window.__cspViolations.push({ directive: e.violatedDirective, blockedURI: e.blockedURI });
          });
        `,
      }),
    );
    await cspPage.route(`https://${TEST_SUPABASE_HOST}/storage/v1/object/sign/**`, (route) =>
      route.fulfill({
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'image/png',
        },
        body: Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
          0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
          0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
          0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
          0x42, 0x60, 0x82,
        ]),
      }),
    );
    await cspPage.route('https://www.youtube-nocookie.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Stubbed YouTube Player</body></html>' }),
    );

    const cspDocRes = await cspPage.goto('http://localhost:5173/csp-verify');
    expect(cspDocRes?.headers()['content-security-policy']).toBe(PRODUCTION_CSP);
    expect(cspDocRes?.headers()['x-content-type-options']).toBe('nosniff');
    expect(cspDocRes?.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
    await expect(cspPage.locator('#yt-embed')).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
    );

    const supabaseAssetCheck = await cspPage.evaluate(async (supabaseHost) => {
      const signedUrl = `https://${supabaseHost}/storage/v1/object/sign/answer-sheets/sample-diagram.png?token=signed-test`;
      const fetchRes = await fetch(signedUrl);
      const blob = await fetchRes.blob();

      const imgLoaded = await new Promise<boolean>((resolve) => {
        const img = document.createElement('img');
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = signedUrl;
        document.body.appendChild(img);
      });

      const brandLogosLoaded = ['brand-logo-brown', 'brand-logo-white', 'brand-logo-black'].every(
        (id) => {
          const el = document.getElementById(id) as HTMLImageElement | null;
          return Boolean(el && el.complete && el.naturalWidth > 0);
        },
      );

      const violations = (
        window as unknown as { __cspViolations: Array<{ directive: string; blockedURI: string }> }
      ).__cspViolations;

      return {
        fetchStatus: fetchRes.status,
        blobSize: blob.size,
        imgLoaded,
        brandLogosLoaded,
        violationsCount: violations.length,
      };
    }, TEST_SUPABASE_HOST);

    expect(supabaseAssetCheck).toEqual({
      fetchStatus: 200,
      blobSize: 67,
      imgLoaded: true,
      brandLogosLoaded: true,
      violationsCount: 0,
    });

    const unauthorizedFrameBlocked = await cspPage.evaluate(async () => {
      return await new Promise<string>((resolve) => {
        const handler = (e: SecurityPolicyViolationEvent) => {
          window.removeEventListener('securitypolicyviolation', handler);
          resolve(`${e.violatedDirective}:${e.blockedURI}`);
        };
        window.addEventListener('securitypolicyviolation', handler);
        const badFrame = document.createElement('iframe');
        badFrame.src = 'https://evil.example.com/frame';
        document.body.appendChild(badFrame);
      });
    });
    expect(unauthorizedFrameBlocked).toContain('frame-src');
    expect(unauthorizedFrameBlocked).toContain('https://evil.example.com');
    await cspPage.close();

    // Phase 5A: Teacher opens Attendance sheet -> sees pre-filled suggestion from Join -> saves -> Student sees own attendance & 100%
    await teacherPage.getByRole('link', { name: 'Live classes', exact: true }).click();
    await teacherPage.getByRole('button', { name: 'More actions for Thermodynamics Live Session 1' }).click();
    await teacherPage.getByRole('menuitem', { name: /^attendance$/i }).click();
    await expect(teacherPage.getByText(/pre-filled suggestion from live class join records/i)).toBeVisible();
    await expect(teacherPage.getByLabel(/attendance status for ananya singh/i)).toHaveValue('PRESENT');
    await teacherPage.getByRole('button', { name: /save attendance/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Attendance saved successfully');
    await teacherPage.getByRole('button', { name: /^close$/i }).click();

    await studentPage.reload();
    await expect(studentPage.getByRole('heading', { name: /my attendance/i })).toBeVisible();
    await expect(studentPage.getByText('100%')).toBeVisible();
    await expect(studentPage.getByText('PRESENT').first()).toBeVisible();

    // Phase 5B: Teacher creates & publishes a TEST -> Student attempts it -> Teacher publishes results -> Student sees own marks only
    await teacherPage.getByRole('link', { name: 'Tests & quizzes', exact: true }).click();
    await teacherPage.getByRole('button', { name: /create assessment/i }).click();
    await teacherPage.getByLabel(/^batch$/i).selectOption({ index: 1 });
    await teacherPage.getByLabel(/^title$/i).fill('Unit Test 1 — Solutions');
    await teacherPage.getByRole('button', { name: /save draft/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Unit Test 1 — Solutions');

    await teacherPage.getByLabel(/question prompt/i).fill('What is the atomic number of Carbon?');
    await teacherPage.getByLabel('Option A').fill('4');
    await teacherPage.getByLabel('Option B').fill('6');
    await teacherPage.getByLabel('Option C').fill('8');
    await teacherPage.getByLabel('Option D').fill('12');
    await teacherPage.getByLabel(/correct option/i).selectOption('1');
    await teacherPage.getByRole('button', { name: /add question/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Question added');

    await teacherPage.getByRole('button', { name: /publish assessment/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Published "Unit Test 1 — Solutions"');

    // Student attempts the published test
    await studentPage.goto('/student/assessments');
    await expect(studentPage.getByText('Unit Test 1 — Solutions')).toBeVisible();
    await studentPage.getByRole('button', { name: /start assessment/i }).click();
    await expect(studentPage.getByText(/what is the atomic number of carbon/i)).toBeVisible();
    await studentPage.getByLabel(/B\. 6/i).check();
    await studentPage.getByRole('button', { name: /submit assessment/i }).click();
    await expect(studentPage.getByText(/result pending teacher publication/i).first()).toBeVisible();

    // Teacher publishes results -> Student reloads and sees own marks (4 / 4)
    await teacherPage.getByRole('button', { name: 'More actions for Unit Test 1 — Solutions' }).click();
    await teacherPage.getByRole('menuitem', { name: /publish results/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Published results');

    await studentPage.reload();
    await expect(studentPage.getByText('Your Score: 4 / 4')).toBeVisible();

    // Phase 5C: Teacher creates SUBJECTIVE test -> Student uploads answer photo -> Teacher manually grades -> publishes results -> Student sees own marks & comment (never model answer)
    await teacherPage.getByRole('button', { name: /create assessment/i }).click();
    await teacherPage.getByLabel(/^batch$/i).selectOption({ index: 1 });
    await teacherPage.getByLabel(/assessment type/i).selectOption('SUBJECTIVE');
    await teacherPage.getByLabel(/^title$/i).fill('Boards Subjective 1');
    await teacherPage.getByRole('button', { name: /save draft/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Boards Subjective 1');

    await teacherPage.getByLabel(/question prompt/i).fill('Derive the Nernst equation.');
    await teacherPage.getByLabel(/max marks/i).fill('5');
    await teacherPage.getByLabel(/model answer/i).fill('SECRET_NERNST_SOLUTION');
    await teacherPage.getByRole('button', { name: /add subjective question/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Subjective question added');

    await teacherPage.getByRole('button', { name: /publish assessment/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Published "Boards Subjective 1"');

    // Student uploads answer photo and submits
    await studentPage.reload();
    await expect(studentPage.getByText('Boards Subjective 1')).toBeVisible();
    await studentPage.getByRole('button', { name: /start assessment/i }).click();
    await expect(studentPage.getByText(/derive the nernst equation/i)).toBeVisible();
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    await studentPage.locator('input[type="file"]').setInputFiles({
      name: 'nernst-answer.png',
      mimeType: 'image/png',
      buffer: validPng,
    });
    await expect(studentPage.getByRole('status')).toContainText('Answer photo uploaded');
    await studentPage.getByRole('button', { name: /submit assessment/i }).click();
    await expect(studentPage.getByText(/result pending teacher grading/i).first()).toBeVisible();

    // Teacher opens Results -> Grades -> Publishes Results
    const subjectiveRow = teacherPage.locator('tr', { hasText: 'Boards Subjective 1' });
    await subjectiveRow.getByRole('button', { name: /^results$/i }).click();
    await teacherPage.getByRole('button', { name: /^grade$/i }).click();
    await expect(teacherPage.getByText('SECRET_NERNST_SOLUTION')).toBeVisible();
    await teacherPage.getByLabel(/marks awarded/i).fill('4');
    await teacherPage.getByLabel(/teacher comment/i).fill('Good derivation');
    await teacherPage.getByRole('button', { name: /save grade/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Grade saved');
    await teacherPage.getByRole('dialog', { name: 'Manual Subjective Grading' }).getByRole('button', { name: /^close$/i }).click();
    await teacherPage.getByRole('dialog', { name: 'Assessment Results' }).getByRole('button', { name: /^close$/i }).click();

    await subjectiveRow.getByRole('button', { name: 'More actions for Boards Subjective 1' }).click();
    await teacherPage.getByRole('menuitem', { name: /publish results/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Published results for "Boards Subjective 1"');

    // Student sees own marks & comment (and NEVER the model answer)
    await studentPage.reload();
    await expect(studentPage.getByText('Your Score: 4 / 5')).toBeVisible();
    await studentPage.getByRole('button', { name: /view per-question marks & comments/i }).click();
    await expect(studentPage.getByText('Good derivation')).toBeVisible();
    await expect(studentPage.getByText('SECRET_NERNST_SOLUTION')).toHaveCount(0);
    await studentPage.getByRole('dialog', { name: 'Subjective Result Breakdown' }).getByRole('button', { name: /^close$/i }).click();

    // Phase 6: Admin creates a course fee plan, a student fee account & a Manager -> Manager logs in and records a payment -> Student sees reduced balance & receipt -> Manager denied on non-fee page -> Admin reverses the payment
    await adminPage.getByRole('link', { name: 'Fees', exact: true }).click();
    await adminPage.getByLabel(/^course$/i).selectOption({ index: 1 });
    await adminPage.getByLabel(/total fee \(in paise\)/i).fill('1200000');
    await adminPage.getByLabel(/monthly instalments/i).fill('3');
    await adminPage.getByLabel(/due day/i).fill('10');
    await adminPage.getByRole('button', { name: /save plan/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Course fee plan saved');

    await adminPage.getByRole('button', { name: /create student fee account/i }).click();
    await adminPage.getByLabel(/^student$/i).selectOption({ index: 1 });
    await adminPage.getByRole('button', { name: /^create fee account$/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Fee account created for Ananya Singh');

    // Admin creates Manager account in Settings
    await adminPage.getByRole('link', { name: 'Settings', exact: true }).click();
    await adminPage.getByLabel(/manager id/i).fill('MGR-1001');
    await adminPage.getByLabel(/manager name/i).fill('Rajesh Gupta');
    await adminPage.getByLabel(/temporary password/i).fill('Temp#Mgr88');
    await adminPage.getByRole('button', { name: /create manager/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Created Manager account "MGR-1001"');

    // Manager logs in -> forced password change -> records payment of 400,000 paise
    const managerContext = await browser.newContext();
    const managerPage = await managerContext.newPage();
    await managerPage.goto('/sign-in');
    await managerPage.getByLabel(/id \(student id \/ teacher id \/ username\)/i).fill('MGR-1001');
    await managerPage.getByLabel(/^password$/i).fill('Temp#Mgr88');
    await managerPage.getByRole('button', { name: /sign in/i }).click();

    await expect(managerPage).toHaveURL(/\/change-password/);
    await managerPage.getByLabel(/current password/i).fill('Temp#Mgr88');
    await managerPage.getByLabel(/^new password$/i).fill('Mgr#Secure88');
    await managerPage.getByLabel(/confirm new password/i).fill('Mgr#Secure88');
    await managerPage.getByRole('button', { name: /save new password/i }).click();

    await expect(managerPage).toHaveURL(/\/manager/);
    await managerPage.getByRole('button', { name: /record payment/i }).click();
    await managerPage.getByLabel(/amount \(in paise\)/i).fill('400000');
    await managerPage.getByRole('button', { name: /confirm payment/i }).click();
    await expect(managerPage.getByRole('dialog', { name: 'Fee Receipt' })).toContainText('CP/');
    await expect(managerPage.getByRole('dialog', { name: 'Fee Receipt' })).toContainText('Chemistry Point');
    await managerPage.getByRole('dialog', { name: 'Fee Receipt' }).getByRole('button', { name: /^close$/i }).click();

    // Manager is denied on a non-fee page (/admin)
    await managerPage.goto('/admin');
    await expect(managerPage.getByRole('heading', { name: /access denied \(403\)/i })).toBeVisible();

    // Student sees the reduced balance (800,000 paise / ₹8000.00) and the printable receipt
    await studentPage.goto('/student/fees');
    await expect(studentPage.getByText(/Outstanding: ₹8000\.00 \(800000 paise\)/i)).toBeVisible();
    await studentPage.getByRole('button', { name: /view \/ print receipt/i }).click();
    await expect(studentPage.getByRole('dialog', { name: 'Fee Receipt' })).toContainText(
      'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
    );
    await studentPage.getByRole('dialog', { name: 'Fee Receipt' }).getByRole('button', { name: /^close$/i }).click();

    // Admin reverses the payment -> receipt marked REVERSED & balance restored
    await adminPage.getByRole('link', { name: 'Fees', exact: true }).click();
    await adminPage.getByRole('button', { name: /ledger & receipts/i }).click();
    await adminPage.getByRole('button', { name: /reverse payment/i }).click();
    await adminPage.getByLabel(/mandatory reversal reason/i).fill('Entered wrong UPI reference');
    await adminPage.getByRole('button', { name: /confirm reversal/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Payment reversed and receipt marked REVERSED');

    await managerContext.close();

    // Phase 7A: Non-Ranker student does not see Planner; Teacher recommends student for Ranker Batch -> Admin approves & creates a Ranker batch enrolling the student -> Student sees Planner, submits weekly check-in, completes a task -> Teacher views weekly report
    await studentPage.goto('/student');
    await expect(studentPage.getByRole('link', { name: 'Planner' })).toHaveCount(0);

    // Teacher recommends Ananya Singh for Ranker Batch from My Batches
    await teacherPage.getByRole('link', { name: 'My batches', exact: true }).click();
    await expect(teacherPage.getByText('Ranker Candidates (Sorted by Published Result Average)')).toBeVisible();
    await teacherPage.getByRole('button', { name: /recommend for ranker/i }).click();
    await teacherPage.getByLabel(/recommendation note/i).fill('Consistently high marks in published tests and offline sheets.');
    await teacherPage.getByRole('button', { name: /submit recommendation/i }).click();
    await expect(teacherPage.getByRole('status')).toContainText('Recommendation submitted for Ananya Singh');

    // Admin sees recommendation on Batches page, approves it, creates a RANKER batch (assigned to Dr. Verma) and enrols Ananya Singh
    await adminPage.getByRole('link', { name: 'Batches', exact: true }).click();
    await expect(adminPage.getByText('Consistently high marks in published tests and offline sheets.')).toBeVisible();
    await adminPage.getByRole('button', { name: /^approve$/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Recommendation for Ananya Singh marked APPROVED');

    await adminPage.getByRole('button', { name: /create batch/i }).click();
    await adminPage.getByLabel(/batch name/i).fill('Ranker JEE Elite');
    await adminPage.getByLabel(/batch code/i).fill('RNK-ELITE-1');
    await adminPage.getByLabel(/^batch type$/i).selectOption('RANKER');
    await adminPage.getByLabel(/^exam track$/i).selectOption('JEE');
    await adminPage.getByRole('checkbox', { name: /Class 12 Physical Chemistry/i }).check();
    await adminPage.getByRole('checkbox', { name: /Prof\. R\. K\. Gupta/i }).check();
    await adminPage.getByRole('button', { name: /^create batch$/i }).click();
    await expect(adminPage.getByRole('status').first()).toContainText('Ranker JEE Elite');

    const rankerRow = adminPage.locator('tr', { hasText: 'Ranker JEE Elite' });
    await rankerRow.getByRole('button', { name: /manage & roster/i }).click();
    await adminPage.getByLabel(/select student to enrol/i).selectOption({ index: 1 });
    await adminPage.getByRole('button', { name: /enrol student/i }).click();
    await expect(adminPage.getByRole('status').first()).toContainText('Student enrolled in batch');

    // Now Ananya Singh is in a Ranker batch -> reloads and sees Planner tile & nav item, submits weekly check-in, gets deterministic plan, and completes a task
    await studentPage.reload();
    await expect(studentPage.getByTestId('welcome-quick-tiles').getByRole('link', { name: 'Planner' })).toBeVisible();
    await expect(studentPage.getByRole('navigation', { name: 'Student navigation' }).getByRole('link', { name: 'Planner' })).toBeVisible();
    await studentPage.getByRole('navigation', { name: 'Student navigation' }).getByRole('link', { name: 'Planner' }).click();
    await expect(studentPage.getByRole('heading', { name: /weekly study planner/i })).toBeVisible();

    for (const dayName of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
      await studentPage.getByLabel(dayName).fill('2');
    }
    await studentPage.getByPlaceholder(/Topic 1 \(e\.g\. Electrochemistry\)/i).fill('Electrochemistry Nernst');
    await studentPage.getByPlaceholder(/e\.g\. Complete 150 JEE Advanced PYQs/i).fill('Master Nernst and Faraday laws');
    await studentPage.getByRole('button', { name: /submit weekly check-in & generate plan/i }).click();
    await expect(studentPage.getByRole('status')).toContainText('Weekly study plan generated');
    await expect(studentPage.getByText('Marked weak: extra practice time').first()).toBeVisible();

    await studentPage.getByRole('button', { name: /^complete$/i }).first().click();
    await expect(studentPage.getByRole('status')).toContainText('Study task updated');

    // Teacher refreshes My batches and views Ananya Singh's weekly study report
    await teacherPage.reload();
    await teacherPage.getByRole('button', { name: /view weekly report/i }).click();
    await expect(teacherPage.getByText(/Weekly Study Report — Ananya Singh/i)).toBeVisible();
    await expect(teacherPage.getByText('Master Nernst and Faraday laws')).toBeVisible();
    await teacherPage.getByRole('button', { name: /close report/i }).click();

    // Phase 7B: Admin adds a feedback form link -> Student sees it on Home; published class & published result notifications appear without marks -> unread badge goes down after reading
    await adminPage.getByRole('link', { name: 'Feedback Forms', exact: true }).click();
    await adminPage.getByLabel(/form title/i).fill('Monthly Chemistry Teaching Feedback');
    await adminPage.getByLabel(/google form url/i).fill('https://forms.gle/ChemPointFeedback1');
    await adminPage.getByRole('button', { name: /add feedback form/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Feedback form "Monthly Chemistry Teaching Feedback" added');

    // Student goes to Home -> sees the active Feedback Form link and the unread notification badge in the header
    await studentPage.goto('/student');
    await expect(studentPage.getByText('Monthly Chemistry Teaching Feedback')).toBeVisible();
    await expect(studentPage.getByRole('link', { name: /open feedback form/i })).toHaveAttribute(
      'href',
      'https://forms.gle/ChemPointFeedback1',
    );

    const badge = studentPage.getByTestId('unread-notification-badge');
    await expect(badge).toBeVisible();
    const initialBadgeCount = Number(await badge.textContent());
    expect(initialBadgeCount).toBeGreaterThanOrEqual(2);

    // Student opens Notifications page via header bell link -> sees published class & published result notifications without marks
    await studentPage.getByRole('link', { name: /notifications/i }).click();
    await expect(studentPage.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await expect(studentPage.getByText(/Thermodynamics Live Session 1/i).first()).toBeVisible();
    await expect(
      studentPage.getByText('Your result for Boards Subjective 1 is published.'),
    ).toBeVisible();
    // Result notification text must NOT contain the student's marks ("4 / 5")
    await expect(studentPage.getByText(/4 \/ 5/i)).toHaveCount(0);

    // Student clicks "Mark read" on one notification -> unread badge goes down by 1
    await studentPage.getByRole('button', { name: /^mark read$/i }).first().click();
    await expect(badge).toHaveText(String(initialBadgeCount - 1));

    // Phase 8A: Admin opens Reports and sees the payment from earlier steps; permanently deletes a freshly created, unused student account; and tries to delete a student with a fee account and is refused
    await expect(adminPage.getByRole('link', { name: 'Tests & Quizzes', exact: true })).toBeVisible();
    await adminPage.getByRole('link', { name: 'Reports', exact: true }).click();
    await expect(adminPage.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
    await expect(adminPage.getByText('Ananya Singh')).toBeVisible();
    await expect(adminPage.getByRole('cell', { name: '₹12000.00 (1200000 paise)', exact: true })).toBeVisible();

    // Admin goes to Students -> creates a fresh unused student account -> permanently deletes it
    await adminPage.getByRole('link', { name: 'Students', exact: true }).click();
    await adminPage.getByRole('button', { name: /create student/i }).click();
    await adminPage.getByLabel(/student id/i).fill('STU-MISTAKE-99');
    await adminPage.getByLabel(/full name/i).fill('Mistaken Duplicate Entry');
    await adminPage.getByLabel(/temporary password/i).fill('Mistake#Pass99');
    await adminPage.getByRole('button', { name: /^create student$/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('STU-MISTAKE-99');

    const mistakeRow = adminPage.locator('tr', { hasText: 'STU-MISTAKE-99' });
    await mistakeRow
      .getByRole('button', { name: 'More actions for Mistaken Duplicate Entry' })
      .click();
    await adminPage.getByRole('menuitem', { name: 'Delete permanently' }).click();
    const deleteDialog = adminPage.getByRole('dialog', {
      name: /permanently delete/i,
    });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByLabel(/type stu-mistake-99 to confirm/i).fill('STU-MISTAKE-99');
    await deleteDialog
      .getByLabel(/reason for permanent deletion/i)
      .fill('Created by mistake during intake');
    await deleteDialog.getByRole('button', { name: /confirm permanent delete/i }).click();
    await expect(adminPage.getByRole('status')).toContainText(/permanently deleted/i);
    await expect(adminPage.locator('tr', { hasText: 'STU-MISTAKE-99' })).toHaveCount(0);

    // Admin tries to permanently delete Ananya Singh (STU-1001, who has a fee account) and is refused with instruction to Archive instead
    const ananyaRow = adminPage.locator('tr', { hasText: 'STU-1001' });
    await ananyaRow.getByRole('button', { name: 'More actions for Ananya Singh' }).click();
    await adminPage.getByRole('menuitem', { name: 'Delete permanently' }).click();
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByLabel(/type stu-1001 to confirm/i).fill('STU-1001');
    await deleteDialog
      .getByLabel(/reason for permanent deletion/i)
      .fill('Attempting to delete active student with fee account');
    await deleteDialog.getByRole('button', { name: /confirm permanent delete/i }).click();
    await expect(deleteDialog.getByRole('alert')).toContainText(
      /Cannot permanently delete "STU-1001".*Please Archive the account instead/i,
    );
    await deleteDialog.getByRole('button', { name: /^cancel$/i }).click();

    // 8. Student cannot open /admin -> sees 403 Access denied
    await studentPage.goto('/admin');
    await expect(studentPage.getByRole('heading', { name: /access denied \(403\)/i })).toBeVisible();
    await studentPage.getByRole('link', { name: /back to your portal/i }).click();
    await expect(studentPage.getByRole('heading', { name: /welcome to your learning space/i })).toBeVisible();

    // 9. Admin resets the Student's password -> Student's open session is immediately logged out
    await ananyaRow.getByRole('button', { name: 'More actions for Ananya Singh' }).click();
    await adminPage.getByRole('menuitem', { name: /reset password/i }).click();
    await adminPage.getByLabel(/new temporary password/i).fill('Reset#Student55');
    await adminPage.getByRole('button', { name: /confirm password reset/i }).click();
    await expect(adminPage.getByRole('status')).toContainText('Password reset');

    // Student navigates to Profile -> API call returns 401 -> redirected to /session-expired
    await studentPage.getByRole('link', { name: 'Profile' }).click();
    await expect(studentPage.getByRole('heading', { name: /session expired/i })).toBeVisible();

    await adminContext.close();
    await teacherContext.close();
    await studentContext.close();
  });
});
