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
          'TRUNCATE TABLE "ClassJoin", "RecordedLecture", "StudyMaterial", "ClassSession", "Enrolment", "BatchTeacher", "BatchCourse", "Batch", "Course", "StudentProfile", "TeacherProfile", "Subject", "RefreshToken", "Session", "User", "AuditLog" RESTART IDENTITY CASCADE;',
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

    // 1. Admin logs in -> forced password change
    await adminPage.goto('/sign-in');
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

    await studentPage.getByRole('link', { name: 'Schedule & Notes', exact: true }).click();
    await expect(studentPage.getByText('Thermodynamics Live Session 1').first()).toBeVisible();
    await expect(studentPage.getByText('Mole Concept Complete Revision')).toBeVisible();

    // Phase 4: Student clicks "Join class" and iframe src is the youtube-nocookie.com URL built from stored ID (autoplay=0)
    await studentPage.getByRole('button', { name: /join class/i }).click();
    const liveIframe = studentPage.locator('iframe[title*="Thermodynamics Live Session 1"]');
    await expect(liveIframe).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
    );

    // 8. Student cannot open /admin -> sees 403 Access denied
    await studentPage.goto('/admin');
    await expect(studentPage.getByRole('heading', { name: /access denied \(403\)/i })).toBeVisible();
    await studentPage.getByRole('link', { name: /back to your portal/i }).click();
    await expect(studentPage.getByRole('heading', { name: /welcome to your learning space/i })).toBeVisible();

    // 9. Admin resets the Student's password -> Student's open session is immediately logged out
    await adminPage.getByRole('button', { name: /reset password/i }).first().click();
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
