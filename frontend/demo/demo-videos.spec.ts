import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { assertDemoExecutionSafety } from './demo-safety.js';

const demoDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(demoDir, '../..');
const backendRoot = resolve(repoRoot, 'backend');
const videosOutDir = resolve(repoRoot, 'demo-videos');
const screenshotsOutDir = resolve(videosOutDir, 'screenshots');
const tempVideoDir = resolve(videosOutDir, '.tmp-raw');

const demoDbUrl =
  process.env.DEMO_DATABASE_URL ??
  process.env.E2E_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_e2e?schema=public';

/**
 * 3-second title card at the start of each chapter + 2-second pause at the start and end of each video.
 */
const TITLE_CARD_DURATION_MS = 3_000;
const CHAPTER_START_PAUSE_MS = 2_000;
const CHAPTER_END_HOLD_MS = 2_000;

function runSql(sql: string) {
  execFileSync(
    'npx',
    ['prisma', 'db', 'execute', '--schema', '../prisma/schema.prisma', '--stdin'],
    {
      cwd: backendRoot,
      env: { ...process.env, DATABASE_URL: demoDbUrl },
      input: sql,
      shell: true,
    },
  );
}

/**
 * SAFETY GUARDRAIL (same rules as demo:reset):
 * 1. Refuses unless DEMO_DATABASE_URL host is localhost or 127.0.0.1.
 * 2. Refuses unless database name is a local demo, dev, or e2e name.
 * 3. Refuses unless APP_ENV is not production.
 * 4. Refuses unless ALLOW_DEMO_RESET=true is explicitly set.
 * 5. Refuses unless the demo seed data (DEMO-ADMIN, DEMO-MGR-01, DEMO-TCH-101, DEMO-STU-1001) exists in the database.
 */
function assertNonProductionAndDemoSeedExists(): { demoPassword: string } {
  const safety = assertDemoExecutionSafety({
    databaseUrl: demoDbUrl,
    appEnv: process.env.APP_ENV,
    nodeEnv: process.env.NODE_ENV,
    allowDemoReset: process.env.ALLOW_DEMO_RESET,
    demoPassword: process.env.DEMO_PASSWORD,
  });

  runSql(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM "User" WHERE "loginIdNormalized" = 'demo-admin')
         OR NOT EXISTS (SELECT 1 FROM "User" WHERE "loginIdNormalized" = 'demo-mgr-01')
         OR NOT EXISTS (SELECT 1 FROM "User" WHERE "loginIdNormalized" = 'demo-tch-101')
         OR NOT EXISTS (SELECT 1 FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001') THEN
        RAISE EXCEPTION 'DEMO_RECORD_MISSING_DEMO_SEED: Demo seed data (DEMO-ADMIN / DEMO-STU-1001) does not exist in target database. Run "ALLOW_DEMO_RESET=true npm run demo:reset" first.';
      END IF;
    END $$;
  `);

  return { demoPassword: safety.demoPassword };
}

/**
 * Injects:
 * 1. Visible cursor dot (#__demo-cursor-dot) that follows pointer movement + expanding click ring on click.
 * 2. Bottom caption banner (#__demo-caption-banner) with pointer-events: none so it never blocks clicks.
 * 3. Automatic password dot masking on any password or temporary-password input so secrets are never shown in plaintext.
 * 4. Non-blocking window.print() stub for receipt print-preview.
 */
async function installDemoOverlay(context: BrowserContext, isMobile = false) {
  await context.addInitScript((mobileMode: boolean) => {
    window.print = () => {
      // Non-blocking print preview stub for automated video recording
    };

    const maskPasswordInputs = () => {
      const inputs = Array.from(document.querySelectorAll('input'));
      for (const inp of inputs) {
        const id = (inp.getAttribute('id') ?? '').toLowerCase();
        const name = (inp.getAttribute('name') ?? '').toLowerCase();
        const placeholder = (inp.getAttribute('placeholder') ?? '').toLowerCase();
        const labelEl = inp.id ? document.querySelector(`label[for="${inp.id}"]`) : inp.closest('label');
        const labelText = (labelEl?.textContent ?? '').toLowerCase();
        if (
          inp.type === 'password' ||
          id.includes('password') ||
          name.includes('password') ||
          placeholder.includes('password') ||
          labelText.includes('password')
        ) {
          if (inp.type !== 'password') {
            inp.setAttribute('type', 'password');
          }
          inp.style.setProperty('-webkit-text-security', 'disc');
        }
      }
    };

    const ensureOverlayElements = () => {
      if (!document.body) return;
      maskPasswordInputs();

      if (!document.getElementById('__demo-overlay-style')) {
        const style = document.createElement('style');
        style.id = '__demo-overlay-style';
        style.textContent = `
          @keyframes __demoClickPulse {
            0% { transform: translate(-50%, -50%) scale(0.35); opacity: 0.95; }
            100% { transform: translate(-50%, -50%) scale(1.75); opacity: 0; }
          }
          #__demo-cursor-dot {
            position: fixed;
            top: -100px;
            left: -100px;
            width: 20px;
            height: 20px;
            border-radius: 9999px;
            background: rgba(59, 36, 27, 0.92);
            border: 2.5px solid #FFFCF7;
            box-shadow: 0 0 0 3px rgba(142, 197, 255, 0.85), 0 3px 10px rgba(0,0,0,0.35);
            pointer-events: none !important;
            z-index: 2147483646;
            transform: translate(-50%, -50%);
            transition: left 75ms ease-out, top 75ms ease-out, transform 100ms ease-out;
          }
          .__demo-click-ring {
            position: fixed;
            width: 46px;
            height: 46px;
            border-radius: 9999px;
            border: 3px solid #8EC5FF;
            background: rgba(142, 197, 255, 0.22);
            pointer-events: none !important;
            z-index: 2147483645;
            animation: __demoClickPulse 460ms ease-out forwards;
          }
          #__demo-caption-banner {
            position: fixed;
            left: 50%;
            bottom: ${mobileMode ? '70px' : '22px'};
            transform: translateX(-50%);
            max-width: ${mobileMode ? '366px' : '920px'};
            width: calc(100vw - 24px);
            background: rgba(36, 21, 15, 0.94);
            color: #FFFCF7;
            border: 1.5px solid #8EC5FF;
            border-radius: 14px;
            padding: ${mobileMode ? '8px 12px' : '11px 18px'};
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
            font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            pointer-events: none !important;
            z-index: 2147483644;
            display: flex;
            align-items: center;
            gap: 10px;
          }
          #__demo-caption-chapter {
            background: #8EC5FF;
            color: #24150F;
            font-weight: 800;
            font-size: ${mobileMode ? '10px' : '12px'};
            padding: 3px 9px;
            border-radius: 9999px;
            white-space: nowrap;
            letter-spacing: 0.03em;
            text-transform: uppercase;
          }
          #__demo-caption-tag {
            background: #F59E0B;
            color: #24150F;
            font-weight: 800;
            font-size: ${mobileMode ? '9px' : '11px'};
            padding: 2px 8px;
            border-radius: 9999px;
            white-space: nowrap;
            letter-spacing: 0.02em;
          }
          #__demo-caption-text {
            font-size: ${mobileMode ? '12px' : '15px'};
            font-weight: 600;
            line-height: 1.35;
            color: #FFFCF7;
          }
        `;
        document.head.appendChild(style);
      }

      if (!document.getElementById('__demo-cursor-dot')) {
        const dot = document.createElement('div');
        dot.id = '__demo-cursor-dot';
        document.body.appendChild(dot);
      }

      if (!document.getElementById('__demo-caption-banner')) {
        const banner = document.createElement('div');
        banner.id = '__demo-caption-banner';
        const ch = document.createElement('span');
        ch.id = '__demo-caption-chapter';
        ch.textContent = (window as unknown as { __demoChapter?: string }).__demoChapter ?? 'Demo';
        const tag = document.createElement('span');
        tag.id = '__demo-caption-tag';
        const initialTag = (window as unknown as { __demoTag?: string }).__demoTag ?? '';
        tag.textContent = initialTag;
        tag.style.display = initialTag ? 'inline-block' : 'none';
        const txt = document.createElement('span');
        txt.id = '__demo-caption-text';
        txt.textContent =
          (window as unknown as { __demoText?: string }).__demoText ?? 'CoachingOS Live Walkthrough';
        banner.appendChild(ch);
        banner.appendChild(tag);
        banner.appendChild(txt);
        document.body.appendChild(banner);
      }
    };

    window.addEventListener(
      'mousemove',
      (e) => {
        ensureOverlayElements();
        const dot = document.getElementById('__demo-cursor-dot');
        if (dot) {
          dot.style.left = `${e.clientX}px`;
          dot.style.top = `${e.clientY}px`;
        }
      },
      { passive: true, capture: true },
    );

    window.addEventListener(
      'mousedown',
      (e) => {
        ensureOverlayElements();
        const dot = document.getElementById('__demo-cursor-dot');
        if (dot) {
          dot.style.left = `${e.clientX}px`;
          dot.style.top = `${e.clientY}px`;
          dot.style.transform = 'translate(-50%, -50%) scale(0.8)';
          setTimeout(() => {
            dot.style.transform = 'translate(-50%, -50%) scale(1)';
          }, 130);
        }
        const ring = document.createElement('div');
        ring.className = '__demo-click-ring';
        ring.style.left = `${e.clientX}px`;
        ring.style.top = `${e.clientY}px`;
        document.body?.appendChild(ring);
        setTimeout(() => ring.remove(), 480);
      },
      { passive: true, capture: true },
    );

    document.addEventListener('DOMContentLoaded', ensureOverlayElements);
    setInterval(ensureOverlayElements, 250);
  }, isMobile);
}

async function setCaption(
  page: Page,
  chapterLabel: string,
  captionText: string,
  pauseMs = 2400,
  tagText = '',
) {
  await page.evaluate(
    ({ ch, txt, tag }) => {
      const win = window as unknown as {
        __demoChapter?: string;
        __demoText?: string;
        __demoTag?: string;
      };
      win.__demoChapter = ch;
      win.__demoText = txt;
      win.__demoTag = tag;
      const chEl = document.getElementById('__demo-caption-chapter');
      const tagEl = document.getElementById('__demo-caption-tag');
      const txtEl = document.getElementById('__demo-caption-text');
      if (chEl) chEl.textContent = ch;
      if (tagEl) {
        tagEl.textContent = tag;
        tagEl.style.display = tag ? 'inline-block' : 'none';
      }
      if (txtEl) txtEl.textContent = txt;
    },
    { ch: chapterLabel, txt: captionText, tag: tagText },
  );
  if (pauseMs > 0) {
    await page.waitForTimeout(pauseMs);
  }
}

async function moveCursorTo(page: Page, locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) {
    const targetX = box.x + Math.min(box.width / 2, 140);
    const targetY = box.y + box.height / 2;
    await page.mouse.move(targetX, targetY, { steps: 10 });
  }
}

async function demoClick(
  page: Page,
  locator: Locator,
  opts?: { chapter?: string; caption?: string; tag?: string; afterPauseMs?: number },
) {
  if (opts?.chapter && opts?.caption) {
    await setCaption(page, opts.chapter, opts.caption, 1200, opts.tag ?? '');
  }
  await expect(locator).toBeVisible();
  await moveCursorTo(page, locator);
  await locator.click();
  if (opts?.afterPauseMs) {
    await page.waitForTimeout(opts.afterPauseMs);
  }
}

async function demoFill(
  page: Page,
  locator: Locator,
  value: string,
  opts?: {
    chapter?: string;
    caption?: string;
    tag?: string;
    isPassword?: boolean;
    afterPauseMs?: number;
  },
) {
  if (opts?.chapter && opts?.caption) {
    await setCaption(page, opts.chapter, opts.caption, 1000, opts.tag ?? '');
  }
  await expect(locator).toBeVisible();
  await moveCursorTo(page, locator);
  if (opts?.isPassword) {
    await locator.evaluate((el) => {
      if (el instanceof HTMLInputElement) {
        el.setAttribute('type', 'password');
        el.style.setProperty('-webkit-text-security', 'disc');
      }
    });
  }
  await locator.click();
  await locator.fill(value);
  if (opts?.afterPauseMs) {
    await page.waitForTimeout(opts.afterPauseMs);
  }
}

async function saveStepScreenshot(page: Page, filename: string, pauseMs = 900) {
  if (pauseMs > 0) {
    await page.waitForTimeout(pauseMs);
  }
  await page.screenshot({
    path: resolve(screenshotsOutDir, filename),
    fullPage: false,
  });
}

/**
 * Displays a 3-second full-screen title card showing the institute name and chapter title,
 * then removes the title card and holds a 2-second pause on the starting screen before actions begin.
 */
async function showChapterTitleCardAndStartPause(
  page: Page,
  chapterBadge: string,
  chapterTitle: string,
  chapterSubtitle: string,
) {
  await page.evaluate(
    ({ badge, title, subtitle }) => {
      const existing = document.getElementById('__demo-title-card');
      if (existing) existing.remove();

      const card = document.createElement('div');
      card.id = '__demo-title-card';
      card.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:2147483647',
        'background:radial-gradient(circle at center, #4A2E23 0%, #24150F 100%)',
        'color:#FFFCF7',
        'display:flex',
        'flex-direction:column',
        'align-items:center',
        'justify-content:center',
        'text-align:center',
        'padding:28px',
        'font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      ].join(';');

      card.innerHTML = `
        <img src="/brand/logo-white.png" alt="Chemistry Point logo" width="78" height="80" style="height:76px;width:auto;object-fit:contain;margin-bottom:16px;" />
        <div style="font-size:13px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#8EC5FF;margin-bottom:6px;">Chemistry Point, Jhansi</div>
        <div style="background:#8EC5FF;color:#24150F;font-size:11px;font-weight:800;padding:4px 12px;border-radius:999px;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:14px;">${badge}</div>
        <div style="font-size:24px;font-weight:800;line-height:1.25;max-width:720px;color:#FFFCF7;">${title}</div>
        <div style="font-size:14px;font-weight:500;line-height:1.45;max-width:640px;color:#F2E8DA;margin-top:10px;">${subtitle}</div>
      `;
      document.body.appendChild(card);
    },
    { badge: chapterBadge, title: chapterTitle, subtitle: chapterSubtitle },
  );

  // 3-second title card
  await page.waitForTimeout(TITLE_CARD_DURATION_MS);

  await page.evaluate(() => {
    document.getElementById('__demo-title-card')?.remove();
  });

  // 2-second pause at the start of the video before actions begin
  await page.waitForTimeout(CHAPTER_START_PAUSE_MS);
}

async function createChapterSession(
  browser: Browser,
  opts: { width: number; height: number; isMobile?: boolean },
) {
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    hasTouch: Boolean(opts.isMobile),
    isMobile: Boolean(opts.isMobile),
    recordVideo: {
      dir: tempVideoDir,
      size: { width: opts.width, height: opts.height },
    },
  });
  await installDemoOverlay(context, Boolean(opts.isMobile));
  const page = await context.newPage();

  // Stub YouTube nocookie embed with a clear stand-in picture that explicitly states it is NOT a live stream
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html>
<html>
  <body style="margin:0;background:radial-gradient(circle at center,#3B241B 0%,#120A07 100%);color:#FFFCF7;font-family:system-ui,sans-serif;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16px;">
    <div style="background:#F59E0B;color:#24150F;font-weight:800;font-size:11px;padding:4px 10px;border-radius:999px;letter-spacing:0.04em;margin-bottom:10px;">STAND-IN PICTURE FOR DEMO RECORDING — NOT THE LIVE YOUTUBE STREAM</div>
    <div style="font-size:16px;font-weight:800;color:#8EC5FF;">Chemistry Point, Jhansi — Embedded Player Preview</div>
    <div style="font-size:13px;margin-top:6px;color:#F2E8DA;">Electrochemistry: Faraday Laws &amp; Nernst Equation (youtube-nocookie.com)</div>
  </body>
</html>`,
    }),
  );

  return { context, page };
}

async function finalizeChapterVideo(context: BrowserContext, page: Page, outputFilename: string) {
  const video = page.video();
  await context.close();
  if (!video) {
    throw new Error(`No video recorded for ${outputFilename}`);
  }
  const rawVideoPath = await video.path();
  const destPath = resolve(videosOutDir, outputFilename);
  copyFileSync(rawVideoPath, destPath);
  const sizeBytes = statSync(destPath).size;
  process.stdout.write(
    `[demo:record] Saved ${outputFilename} (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB)\n`,
  );
}

test.describe('CoachingOS Automated Demo Videos (Chapters 1 to 5)', () => {
  test.beforeAll(() => {
    const rawYoutubeId = (process.env.DEMO_YOUTUBE_ID ?? '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(rawYoutubeId) || rawYoutubeId === 'DEMO_VIDEO1') {
      console.warn(
        `[demo:record] WARNING: DEMO_YOUTUBE_ID is not set to a real 11-character YouTube video ID (current value: "${rawYoutubeId || '<unset>'}"). Using stand-in preview picture.`,
      );
    }
    assertNonProductionAndDemoSeedExists();
    mkdirSync(videosOutDir, { recursive: true });
    mkdirSync(screenshotsOutDir, { recursive: true });
    mkdirSync(tempVideoDir, { recursive: true });

    // Ensure demo accounts can sign in directly during recording without a forced password-change detour
    runSql(`
      UPDATE "User"
      SET "mustChangePassword" = false
      WHERE "loginIdNormalized" IN (
        'demo-admin',
        'demo-mgr-01',
        'demo-tch-101',
        'demo-tch-102',
        'demo-stu-1001',
        'demo-stu-1002'
      );
    `);
  });

  test.afterAll(() => {
    try {
      rmSync(tempVideoDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows EBUSY lock on temporary raw folder during shutdown
    }
  });

  test('Safety Guard Refusals: refuses non-local host, non-demo/dev/e2e DB name, APP_ENV=production, missing ALLOW_DEMO_RESET=true, and default DEMO_PASSWORD on non-local DB', () => {
    const validBase = {
      databaseUrl: 'postgresql://coachingos:pass@localhost:5433/coachingos_e2e?schema=public',
      appEnv: 'development',
      nodeEnv: 'development',
      allowDemoReset: 'true',
    };

    // 1. Refuses when DEMO_DATABASE_URL host is not localhost or 127.0.0.1
    expect(() =>
      assertDemoExecutionSafety({
        ...validBase,
        databaseUrl: 'postgresql://coachingos:pass@db.chemistrypoint.in:5432/coachingos_demo',
      }),
    ).toThrow(/DEMO_REFUSED_NON_LOCAL_HOST/);

    // 2. Refuses when database name is not a local demo, dev, or e2e name
    expect(() =>
      assertDemoExecutionSafety({
        ...validBase,
        databaseUrl: 'postgresql://coachingos:pass@localhost:5433/coachingos_prod',
      }),
    ).toThrow(/DEMO_REFUSED_INVALID_DB_NAME/);

    expect(() =>
      assertDemoExecutionSafety({
        ...validBase,
        databaseUrl: 'postgresql://coachingos:pass@127.0.0.1:5433/chemistrypoint_live',
      }),
    ).toThrow(/DEMO_REFUSED_INVALID_DB_NAME/);

    // 3. Refuses when APP_ENV is production
    expect(() =>
      assertDemoExecutionSafety({
        ...validBase,
        appEnv: 'production',
      }),
    ).toThrow(/DEMO_REFUSED_IN_PRODUCTION/);

    // 4. Refuses when ALLOW_DEMO_RESET=true is not set
    expect(() =>
      assertDemoExecutionSafety({
        ...validBase,
        allowDemoReset: undefined,
      }),
    ).toThrow(/DEMO_REFUSED_MISSING_ALLOW_FLAG/);

    expect(() =>
      assertDemoExecutionSafety({
        ...validBase,
        allowDemoReset: 'false',
      }),
    ).toThrow(/DEMO_REFUSED_MISSING_ALLOW_FLAG/);

    // 5. Accepts valid local demo/dev/e2e database when ALLOW_DEMO_RESET=true and APP_ENV != production
    const accepted = assertDemoExecutionSafety({
      ...validBase,
      databaseUrl: 'postgresql://coachingos:pass@127.0.0.1:5433/coachingos_demo',
      demoPassword: 'Custom#DemoPass88',
    });
    expect(accepted.host).toBe('127.0.0.1');
    expect(accepted.dbName).toBe('coachingos_demo');
    expect(accepted.demoPassword).toBe('Custom#DemoPass88');
  });

  test('Chapter 1: Admin signs in, creates a subject, a course with its fee plan, a batch (with exam track), a teacher, a student, and enrols the student', async ({
    browser,
  }) => {
    const { demoPassword } = assertNonProductionAndDemoSeedExists();

    // Clean up any entities from a prior Chapter 1 recording so Chapter 1 can be re-recorded idempotently
    runSql(`
      DELETE FROM "FeeAccount" WHERE "courseId" IN (SELECT "id" FROM "Course" WHERE "title" = 'JEE Advanced Electrochemistry & Kinetics');
      DELETE FROM "CourseFeePlan" WHERE "courseId" IN (SELECT "id" FROM "Course" WHERE "title" = 'JEE Advanced Electrochemistry & Kinetics');
      DELETE FROM "Enrolment" WHERE "batchId" IN (SELECT "id" FROM "Batch" WHERE "codeNormalized" = 'ch1-jee-27');
      DELETE FROM "BatchTeacher" WHERE "batchId" IN (SELECT "id" FROM "Batch" WHERE "codeNormalized" = 'ch1-jee-27');
      DELETE FROM "BatchCourse" WHERE "batchId" IN (SELECT "id" FROM "Batch" WHERE "codeNormalized" = 'ch1-jee-27');
      DELETE FROM "Batch" WHERE "codeNormalized" = 'ch1-jee-27';
      DELETE FROM "Course" WHERE "title" = 'JEE Advanced Electrochemistry & Kinetics';
      DELETE FROM "TeacherProfile" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'ch1-tch-201');
      DELETE FROM "StudentProfile" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'ch1-stu-2001');
      DELETE FROM "Session" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "loginIdNormalized" IN ('ch1-tch-201', 'ch1-stu-2001'));
      DELETE FROM "User" WHERE "loginIdNormalized" IN ('ch1-tch-201', 'ch1-stu-2001');
      DELETE FROM "Subject" WHERE "nameNormalized" = 'physical chemistry';
    `);

    const CH = 'Chapter 1 • Admin Setup';
    const { context, page } = await createChapterSession(browser, { width: 1280, height: 720 });

    // 1. Admin signs in (DEMO-ADMIN comes from seed:demo)
    await page.goto('/sign-in');
    await showChapterTitleCardAndStartPause(
      page,
      'Chapter 1 of 5',
      'Admin Setup & Student Enrolment',
      'Sign in, create a Subject, Course & Fee Plan, JEE Batch, Teacher, Student, and enrol the Student',
    );
    await setCaption(
      page,
      CH,
      'Admin signs in to Chemistry Point CoachingOS with DEMO-ADMIN account',
      1500,
      'Demo data pre-loaded',
    );
    await demoFill(page, page.getByLabel(/id \(student id \/ teacher id \/ username\)/i), 'DEMO-ADMIN', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/^password$/i), demoPassword, {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await demoClick(page, page.getByRole('button', { name: /sign in/i }), {
      chapter: CH,
      caption: 'Admin opens the Institute Overview dashboard',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('heading', { name: /institute overview/i })).toBeVisible();
    await saveStepScreenshot(page, 'ch01-01-admin-signed-in.png', 2500);

    // 2. Admin creates a Subject and a Course
    await demoClick(page, page.getByRole('link', { name: 'Courses', exact: true }), {
      chapter: CH,
      caption: 'Admin navigates to Courses & Subjects to add a new subject',
      afterPauseMs: 2500,
    });
    await demoFill(page, page.getByPlaceholder(/new subject name/i), 'Physical Chemistry', {
      chapter: CH,
      caption: 'Admin creates a new subject: "Physical Chemistry"',
      afterPauseMs: 1500,
    });
    await demoClick(page, page.getByRole('button', { name: /add subject/i }), {
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status')).toContainText('Physical Chemistry');
    await saveStepScreenshot(page, 'ch01-02-subject-created.png', 2000);

    await demoClick(page, page.getByRole('button', { name: /create course/i }), {
      chapter: CH,
      caption: 'Admin creates a new course linked to Physical Chemistry',
      afterPauseMs: 2000,
    });
    await demoFill(page, page.getByLabel(/course title/i), 'JEE Advanced Electrochemistry & Kinetics', {
      afterPauseMs: 1500,
    });
    await page.getByLabel(/^subject$/i).selectOption({ label: 'Physical Chemistry' });
    await page.waitForTimeout(1200);
    await demoFill(
      page,
      page.getByLabel(/description/i),
      'Electrochemical cells, Nernst equation, conductance, and chemical kinetics for JEE.',
      { afterPauseMs: 1500 },
    );
    await demoClick(page, page.getByRole('button', { name: /^create course$/i }), {
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status')).toContainText('JEE Advanced Electrochemistry & Kinetics');

    // 3. Admin sets the Course Fee Plan on Fees page
    await demoClick(page, page.getByRole('link', { name: 'Fees', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Fees to configure the course fee plan (in integer paise)',
      afterPauseMs: 2500,
    });
    const courseSelect = page.getByLabel(/^course$/i);
    await expect(courseSelect).toBeVisible();
    const courseOptionValue = await courseSelect
      .locator('option', { hasText: 'JEE Advanced Electrochemistry & Kinetics' })
      .first()
      .getAttribute('value');
    expect(courseOptionValue).toBeTruthy();
    await courseSelect.selectOption(courseOptionValue!);
    await page.waitForTimeout(1200);
    await demoFill(page, page.getByLabel(/total fee \(in paise\)/i), '1500000', {
      chapter: CH,
      caption: 'Admin sets course fee plan: ₹15,000 (15,00,000 paise) in 3 monthly instalments due on the 10th',
      afterPauseMs: 1500,
    });
    await demoFill(page, page.getByLabel(/monthly instalments/i), '3', { afterPauseMs: 1000 });
    await demoFill(page, page.getByLabel(/due day/i), '10', { afterPauseMs: 1000 });
    await demoClick(page, page.getByRole('button', { name: /save plan/i }), { afterPauseMs: 3000 });
    await expect(page.getByRole('status')).toContainText('Course fee plan saved');
    await saveStepScreenshot(page, 'ch01-03-course-and-fee-plan.png', 2000);

    // 4. Admin creates a Batch (with exam track JEE) linked to the new Course
    await demoClick(page, page.getByRole('link', { name: 'Batches', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Batches to create a new JEE batch',
      afterPauseMs: 2500,
    });
    await demoClick(page, page.getByRole('button', { name: /create batch/i }), {
      chapter: CH,
      caption: 'Admin creates a new batch with Exam Track set to JEE',
      afterPauseMs: 1800,
    });
    await demoFill(page, page.getByLabel(/batch name/i), 'JEE Advanced Morning Batch', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/batch code/i), 'CH1-JEE-27', { afterPauseMs: 1200 });
    await page.getByLabel(/^exam track$/i).selectOption('JEE');
    await page.waitForTimeout(1000);
    await demoFill(page, page.getByLabel(/academic year/i), '2026-27', { afterPauseMs: 1000 });
    await page
      .getByRole('checkbox', { name: /JEE Advanced Electrochemistry & Kinetics/i })
      .check();
    await page.waitForTimeout(1200);
    await demoClick(page, page.getByRole('button', { name: /^create batch$/i }), {
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status').first()).toContainText('JEE Advanced Morning Batch');
    await saveStepScreenshot(page, 'ch01-04-batch-created.png', 2000);

    // 5. Admin creates a Teacher assigned to Physical Chemistry and the new Batch
    await demoClick(page, page.getByRole('link', { name: 'Teachers', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Teachers to create a new teacher account',
      afterPauseMs: 2500,
    });
    await demoClick(page, page.getByRole('button', { name: /create teacher/i }), {
      chapter: CH,
      caption: 'Admin creates Teacher "Dr. Arvind Kulkarni" (CH1-TCH-201) for Physical Chemistry',
      afterPauseMs: 1800,
    });
    await demoFill(page, page.getByLabel(/teacher id/i), 'CH1-TCH-201', { afterPauseMs: 1200 });
    await demoFill(page, page.getByLabel(/full name/i), 'Dr. Arvind Kulkarni', {
      afterPauseMs: 1200,
    });
    await page
      .getByLabel(/subject \(one subject per teacher\)/i)
      .selectOption({ label: 'Physical Chemistry' });
    await page.waitForTimeout(1000);
    await demoFill(page, page.getByLabel(/initial temporary password/i), 'Teach#Pass99', {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await page.getByRole('checkbox', { name: /JEE Advanced Morning Batch/i }).check();
    await page.waitForTimeout(1000);
    await demoClick(page, page.getByRole('button', { name: /^create teacher$/i }), {
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status')).toContainText('CH1-TCH-201');
    await saveStepScreenshot(page, 'ch01-05-teacher-created.png', 2000);

    // 6. Admin creates a Student account
    await demoClick(page, page.getByRole('link', { name: 'Students', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Students to create a new student account',
      afterPauseMs: 2500,
    });
    await demoClick(page, page.getByRole('button', { name: /create student/i }), {
      chapter: CH,
      caption: 'Admin creates Student "Vikramaditya Rao" (CH1-STU-2001)',
      afterPauseMs: 1800,
    });
    await demoFill(page, page.getByLabel(/student id/i), 'CH1-STU-2001', { afterPauseMs: 1200 });
    await demoFill(page, page.getByLabel(/full name/i), 'Vikramaditya Rao', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/initial temporary password/i), 'Student#Pass99', {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await demoClick(page, page.getByRole('button', { name: /^create student$/i }), {
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status')).toContainText('CH1-STU-2001');

    // 7. Admin enrols the Student in the Batch via Batches -> Manage & roster
    await demoClick(page, page.getByRole('link', { name: 'Batches', exact: true }), {
      chapter: CH,
      caption: 'Admin opens the batch roster to enrol Vikramaditya Rao in JEE Advanced Morning Batch',
      afterPauseMs: 2500,
    });
    const batchRow = page.locator('tr', { hasText: 'CH1-JEE-27' });
    await demoClick(page, batchRow.getByRole('button', { name: /manage & roster/i }), {
      afterPauseMs: 2500,
    });
    const studentSelect = page.getByLabel(/select student to enrol/i);
    const stuOptVal = await studentSelect
      .locator('option', { hasText: 'CH1-STU-2001' })
      .first()
      .getAttribute('value');
    expect(stuOptVal).toBeTruthy();
    await studentSelect.selectOption(stuOptVal!);
    await page.waitForTimeout(1200);
    await demoFill(
      page,
      page.getByPlaceholder(/reason \/ note/i),
      'Enrolled in JEE Advanced Morning Batch 2026-27',
      { afterPauseMs: 1200 },
    );
    await demoClick(page, page.getByRole('button', { name: /^enrol student$/i }), {
      chapter: CH,
      caption: 'Student Vikramaditya Rao is now actively enrolled in JEE Advanced Morning Batch',
      afterPauseMs: 3500,
    });
    await expect(page.getByRole('status').first()).toContainText('Student enrolled in batch');
    await saveStepScreenshot(page, 'ch01-06-student-enrolled.png', 1000);
    await page.waitForTimeout(CHAPTER_END_HOLD_MS);

    await finalizeChapterVideo(context, page, '01-admin-setup-and-enrolment.webm');
  });

  test('Chapter 2: Teacher schedules a live class with a link, publishes, goes live, takes attendance (showing pre-filled suggestion from join), and creates and publishes an MCQ test', async ({
    browser,
  }) => {
    const { demoPassword } = assertNonProductionAndDemoSeedExists();

    // Clean up any previous Chapter 2 class or test so Chapter 2 can be re-recorded cleanly
    runSql(`
      UPDATE "User" SET "mustChangePassword" = false WHERE "loginIdNormalized" IN ('demo-tch-101', 'demo-stu-1001');
      DELETE FROM "AttendanceCorrection" WHERE "attendanceRecordId" IN (
        SELECT ar."id" FROM "AttendanceRecord" ar
        JOIN "ClassSession" cs ON cs."id" = ar."classId"
        WHERE cs."title" = 'Electrochemistry — Faraday Laws Live Session'
      );
      DELETE FROM "AttendanceRecord" WHERE "classId" IN (
        SELECT "id" FROM "ClassSession" WHERE "title" = 'Electrochemistry — Faraday Laws Live Session'
      );
      DELETE FROM "ClassJoin" WHERE "classId" IN (
        SELECT "id" FROM "ClassSession" WHERE "title" = 'Electrochemistry — Faraday Laws Live Session'
      );
      DELETE FROM "ClassSession" WHERE "title" = 'Electrochemistry — Faraday Laws Live Session';
      DELETE FROM "AssessmentAnswer" WHERE "attemptId" IN (
        SELECT aa."id" FROM "AssessmentAttempt" aa
        JOIN "Assessment" a ON a."id" = aa."assessmentId"
        WHERE a."title" = 'Electrochemistry MCQ Practice Test'
      );
      DELETE FROM "AssessmentAttempt" WHERE "assessmentId" IN (
        SELECT "id" FROM "Assessment" WHERE "title" = 'Electrochemistry MCQ Practice Test'
      );
      DELETE FROM "AssessmentQuestion" WHERE "assessmentId" IN (
        SELECT "id" FROM "Assessment" WHERE "title" = 'Electrochemistry MCQ Practice Test'
      );
      DELETE FROM "Assessment" WHERE "title" = 'Electrochemistry MCQ Practice Test';
    `);

    const CH = 'Chapter 2 • Teacher Workflow';
    const { context, page } = await createChapterSession(browser, { width: 1280, height: 720 });

    // 1. Teacher signs in (DEMO-TCH-101 and DEMO-JEE-12A come from seed:demo)
    await page.goto('/sign-in');
    await showChapterTitleCardAndStartPause(
      page,
      'Chapter 2 of 5',
      'Teacher Live Class, Attendance & MCQ Test',
      'Schedule a YouTube Live class, publish, go live, finalise pre-filled join attendance, and publish an MCQ test',
    );
    await setCaption(
      page,
      CH,
      'Teacher Prof. R. K. Gupta (DEMO-TCH-101) signs in to the Teacher Portal',
      1500,
      'Demo data pre-loaded',
    );
    await demoFill(page, page.getByLabel(/id \(student id \/ teacher id \/ username\)/i), 'DEMO-TCH-101', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/^password$/i), demoPassword, {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await demoClick(page, page.getByRole('button', { name: /sign in/i }), {
      chapter: CH,
      caption: 'Teacher views assigned batches and teaching dashboard',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('heading', { name: /teacher dashboard/i })).toBeVisible();
    await saveStepScreenshot(page, 'ch02-01-teacher-dashboard.png', 2000);

    // 2. Teacher schedules a live class with an unlisted YouTube link (initially draft, then publishes)
    await demoClick(page, page.getByRole('link', { name: 'Live classes', exact: true }), {
      chapter: CH,
      caption: 'Teacher opens Live Classes to schedule a new YouTube Live session',
      afterPauseMs: 2500,
    });
    await demoClick(page, page.getByRole('button', { name: /schedule class/i }), {
      chapter: CH,
      caption: 'Teacher fills class details and pastes the unlisted YouTube Live link',
      afterPauseMs: 2000,
    });
    const batchSelect = page.getByLabel(/^batch$/i);
    const jeeOptVal = await batchSelect
      .locator('option', { hasText: 'DEMO-JEE-12A' })
      .first()
      .getAttribute('value');
    expect(jeeOptVal).toBeTruthy();
    await batchSelect.selectOption(jeeOptVal!);
    await page.waitForTimeout(1000);
    await demoFill(
      page,
      page.getByLabel(/class title/i),
      'Electrochemistry — Faraday Laws Live Session',
      { afterPauseMs: 1400 },
    );
    await demoFill(
      page,
      page.getByLabel(/youtube unlisted link or 11-char video id/i),
      'https://youtu.be/M7lc1UVf-VE',
      { afterPauseMs: 1400 },
    );
    await demoClick(page, page.getByRole('button', { name: /save class/i }), {
      chapter: CH,
      caption: 'Teacher saves the class as a draft, then publishes it to enrolled students',
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status')).toContainText('Electrochemistry — Faraday Laws Live Session');

    // 3. Teacher publishes the class, then clicks "Go Live"
    const classRow = page.locator('tr', { hasText: 'Electrochemistry — Faraday Laws Live Session' });
    await demoClick(page, classRow.getByRole('button', { name: /publish to students/i }), {
      chapter: CH,
      caption: 'Teacher publishes the scheduled live class so students can see it on their schedule',
      afterPauseMs: 3000,
    });
    await saveStepScreenshot(page, 'ch02-02-class-published.png', 1800);

    await demoClick(page, classRow.getByRole('button', { name: /go live/i }), {
      chapter: CH,
      caption: 'Teacher clicks "Go Live" (Note: YouTube player in demo is a stand-in picture, not a live stream)',
      tag: 'Stand-in YouTube picture',
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status')).toContainText('is now LIVE');
    await saveStepScreenshot(page, 'ch02-03-class-live.png', 1800);

    // Record a student join record on the LIVE class so the Attendance sheet demonstrates the pre-filled join suggestion
    runSql(`
      INSERT INTO "ClassJoin" ("id", "classId", "studentUserId", "joinedAt")
      SELECT
        '55555555-5555-4555-8555-555555555101',
        cs."id",
        u."id",
        NOW() - INTERVAL '2 minutes'
      FROM "ClassSession" cs, "User" u
      WHERE cs."title" = 'Electrochemistry — Faraday Laws Live Session'
        AND u."loginIdNormalized" = 'demo-stu-1001'
      ON CONFLICT ("classId", "studentUserId") DO NOTHING;
    `);

    // 4. Teacher opens Attendance sheet (from row ActionMenu while class is LIVE), shows pre-filled suggestion from Join, and saves
    await demoClick(
      page,
      classRow.getByRole('button', {
        name: 'More actions for Electrochemistry — Faraday Laws Live Session',
      }),
      {
        chapter: CH,
        caption: 'Teacher opens the class action menu to review and save attendance',
        tag: 'Demo data pre-loaded',
        afterPauseMs: 1800,
      },
    );
    await demoClick(page, page.getByRole('menuitem', { name: /^attendance$/i }), {
      chapter: CH,
      caption: 'Attendance sheet pre-fills PRESENT from the student ClassJoin record',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3500,
    });
    await expect(
      page.getByText(/pre-filled suggestion from live class join records/i),
    ).toBeVisible();
    await expect(page.getByLabel(/attendance status for ananya singh/i)).toHaveValue('PRESENT');
    await saveStepScreenshot(page, 'ch02-04-attendance-prefilled.png', 2200);

    await demoClick(page, page.getByRole('button', { name: /save attendance/i }), {
      chapter: CH,
      caption: 'Teacher reviews and finalises the class attendance sheet',
      afterPauseMs: 3000,
    });
    await expect(page.getByText(/Attendance saved successfully/i)).toBeVisible();
    await demoClick(page, page.getByRole('button', { name: /^close$/i }), { afterPauseMs: 1800 });

    // 5. Teacher creates and publishes an MCQ test
    await demoClick(page, page.getByRole('link', { name: 'Tests & quizzes', exact: true }), {
      chapter: CH,
      caption: 'Teacher opens Tests & Quizzes to create an MCQ test for the JEE batch',
      afterPauseMs: 2500,
    });
    await demoClick(page, page.getByRole('button', { name: /create assessment/i }), {
      chapter: CH,
      caption: 'Teacher configures "Electrochemistry MCQ Practice Test" (+4 correct, -1 wrong)',
      afterPauseMs: 2000,
    });
    const assessBatchSelect = page.getByLabel(/^batch$/i);
    const assessBatchVal = await assessBatchSelect
      .locator('option', { hasText: 'DEMO-JEE-12A' })
      .first()
      .getAttribute('value');
    expect(assessBatchVal).toBeTruthy();
    await assessBatchSelect.selectOption(assessBatchVal!);
    await page.waitForTimeout(1000);
    await demoFill(page, page.getByLabel(/^title$/i), 'Electrochemistry MCQ Practice Test', {
      afterPauseMs: 1400,
    });
    await demoClick(page, page.getByRole('button', { name: /save draft/i }), {
      afterPauseMs: 2800,
    });
    await expect(page.getByRole('status')).toContainText('Electrochemistry MCQ Practice Test');

    // Add Question 1
    await demoFill(
      page,
      page.getByLabel(/question prompt/i),
      'How many Coulombs of charge are carried by 1 mole of electrons (1 Faraday)?',
      {
        chapter: CH,
        caption: 'Teacher adds Question 1 with four options and marks the correct option',
        afterPauseMs: 1400,
      },
    );
    await demoFill(page, page.getByLabel('Option A'), '96500 C mol⁻¹', { afterPauseMs: 900 });
    await demoFill(page, page.getByLabel('Option B'), '6.022 × 10²³ C mol⁻¹', { afterPauseMs: 900 });
    await demoFill(page, page.getByLabel('Option C'), '1.602 × 10⁻¹⁹ C mol⁻¹', { afterPauseMs: 900 });
    await demoFill(page, page.getByLabel('Option D'), '8.314 C mol⁻¹', { afterPauseMs: 900 });
    await page.getByLabel(/correct option/i).selectOption('0');
    await demoClick(page, page.getByRole('button', { name: /add question/i }), {
      afterPauseMs: 2500,
    });
    await expect(page.getByRole('status')).toContainText('Question added');

    // Add Question 2
    await demoFill(
      page,
      page.getByLabel(/question prompt/i),
      'In a standard Daniell cell, oxidation takes place at which electrode?',
      {
        chapter: CH,
        caption: 'Teacher adds Question 2 and publishes the MCQ test to the batch',
        afterPauseMs: 1400,
      },
    );
    await demoFill(page, page.getByLabel('Option A'), 'Copper cathode', { afterPauseMs: 900 });
    await demoFill(page, page.getByLabel('Option B'), 'Zinc anode', { afterPauseMs: 900 });
    await demoFill(page, page.getByLabel('Option C'), 'KCl salt bridge', { afterPauseMs: 900 });
    await demoFill(page, page.getByLabel('Option D'), 'Inert platinum wire', { afterPauseMs: 900 });
    await page.getByLabel(/correct option/i).selectOption('1');
    await demoClick(page, page.getByRole('button', { name: /add question/i }), {
      afterPauseMs: 2500,
    });

    await demoClick(page, page.getByRole('button', { name: /publish assessment/i }), {
      chapter: CH,
      caption: 'Teacher publishes "Electrochemistry MCQ Practice Test" for students to attempt',
      afterPauseMs: 3500,
    });
    await expect(page.getByRole('status')).toContainText(
      'Published "Electrochemistry MCQ Practice Test"',
    );
    await saveStepScreenshot(page, 'ch02-05-mcq-test-published.png', 1000);
    await page.waitForTimeout(CHAPTER_END_HOLD_MS);

    await finalizeChapterVideo(context, page, '02-teacher-live-class-attendance-and-test.webm');
  });

  test('Chapter 3: Student on a phone-sized screen (390 x 844, touch) signs in, opens Schedule, joins the live class, takes the test, opens the notification bell, opens Fees and shows the reminder', async ({
    browser,
  }) => {
    const { demoPassword } = assertNonProductionAndDemoSeedExists();

    // Ensure the live class, published MCQ test, fee account with due-soon reminder, and notifications exist for DEMO-STU-1001
    runSql(`
      UPDATE "User" SET "mustChangePassword" = false WHERE "loginIdNormalized" = 'demo-stu-1001';

      -- Ensure a LIVE published class exists on DEMO-JEE-12A
      INSERT INTO "ClassSession" (
        "id", "batchId", "courseId", "teacherUserId", "title", "classType", "status",
        "isPublished", "youtubeVideoId", "scheduledStart", "scheduledEnd", "createdById", "createdAt", "updatedAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666101',
        b."id",
        c."id",
        t."id",
        'Electrochemistry — Faraday Laws Live Session',
        'LIVE',
        'LIVE',
        true,
        'M7lc1UVf-VE',
        NOW() - INTERVAL '10 minutes',
        NOW() + INTERVAL '50 minutes',
        t."id",
        NOW(),
        NOW()
      FROM "Batch" b
      JOIN "BatchCourse" bc ON bc."batchId" = b."id"
      JOIN "Course" c ON c."id" = bc."courseId"
      JOIN "User" t ON t."loginIdNormalized" = 'demo-tch-101'
      WHERE b."codeNormalized" = 'demo-jee-12a'
        AND NOT EXISTS (
          SELECT 1 FROM "ClassSession" WHERE "title" = 'Electrochemistry — Faraday Laws Live Session'
        )
      LIMIT 1;

      UPDATE "ClassSession"
      SET "status" = 'LIVE', "isPublished" = true
      WHERE "title" = 'Electrochemistry — Faraday Laws Live Session';

      DELETE FROM "ClassJoin"
      WHERE "studentUserId" IN (SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001')
        AND "classId" IN (SELECT "id" FROM "ClassSession" WHERE "title" = 'Electrochemistry — Faraday Laws Live Session');

      -- Ensure the published MCQ test exists and has 0 attempts from DEMO-STU-1001
      INSERT INTO "Assessment" (
        "id", "batchId", "courseId", "createdById", "type", "title", "description",
        "status", "startAt", "endAt", "durationMinutes", "graceMinutes",
        "marksPerCorrect", "negativeMarkingEnabled", "negativeMarksPerWrong",
        "resultsPublished", "createdAt", "updatedAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666201',
        b."id",
        c."id",
        t."id",
        'TEST',
        'Electrochemistry MCQ Practice Test',
        'Chapter 3 mobile walkthrough test',
        'PUBLISHED',
        NOW() - INTERVAL '15 minutes',
        NOW() + INTERVAL '60 minutes',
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
      JOIN "User" t ON t."loginIdNormalized" = 'demo-tch-101'
      WHERE b."codeNormalized" = 'demo-jee-12a'
        AND NOT EXISTS (
          SELECT 1 FROM "Assessment" WHERE "title" = 'Electrochemistry MCQ Practice Test'
        )
      LIMIT 1;

      INSERT INTO "AssessmentQuestion" (
        "id", "assessmentId", "orderIndex", "prompt", "options", "correctOptionIndex", "marks", "createdAt", "updatedAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666211',
        a."id",
        1,
        'How many Coulombs of charge are carried by 1 mole of electrons (1 Faraday)?',
        '["96500 C mol⁻¹", "6.022 × 10²³ C mol⁻¹", "1.602 × 10⁻¹⁹ C mol⁻¹", "8.314 C mol⁻¹"]'::jsonb,
        0,
        4,
        NOW(),
        NOW()
      FROM "Assessment" a
      WHERE a."title" = 'Electrochemistry MCQ Practice Test'
        AND NOT EXISTS (
          SELECT 1 FROM "AssessmentQuestion" aq WHERE aq."assessmentId" = a."id" AND aq."orderIndex" = 1
        )
      LIMIT 1;

      INSERT INTO "AssessmentQuestion" (
        "id", "assessmentId", "orderIndex", "prompt", "options", "correctOptionIndex", "marks", "createdAt", "updatedAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666212',
        a."id",
        2,
        'In a standard Daniell cell, oxidation takes place at which electrode?',
        '["Copper cathode", "Zinc anode", "KCl salt bridge", "Inert platinum wire"]'::jsonb,
        1,
        4,
        NOW(),
        NOW()
      FROM "Assessment" a
      WHERE a."title" = 'Electrochemistry MCQ Practice Test'
        AND NOT EXISTS (
          SELECT 1 FROM "AssessmentQuestion" aq WHERE aq."assessmentId" = a."id" AND aq."orderIndex" = 2
        )
      LIMIT 1;

      DELETE FROM "AssessmentAnswer" WHERE "attemptId" IN (
        SELECT "id" FROM "AssessmentAttempt" WHERE "studentUserId" IN (
          SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001'
        )
      );
      DELETE FROM "AssessmentAttempt" WHERE "studentUserId" IN (
        SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001'
      );

      -- Ensure FeeAccount + overdue/due-soon Instalment + FeeReminder + Notifications exist for DEMO-STU-1001
      -- (Use TRUNCATE because FeeLedgerEntry and FeePaymentAllocation have append-only BEFORE DELETE triggers)
      TRUNCATE TABLE "FeeReceipt", "FeeReceiptCounter", "FeePaymentAllocation", "FeeLedgerEntry", "FeeReminder", "FeeInstalment", "FeeAccount" RESTART IDENTITY CASCADE;

      INSERT INTO "FeeAccount" (
        "id", "studentUserId", "courseId", "startMonth", "totalFeePaise", "instalmentCount", "dueDayOfMonth", "createdById", "createdAt", "updatedAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666301',
        s."id",
        c."id",
        '2026-11',
        1500000,
        3,
        10,
        a."id",
        NOW(),
        NOW()
      FROM "User" s, "Course" c, "User" a
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
        AND c."title" = 'Class 12 JEE Physical & Organic Chemistry'
        AND a."loginIdNormalized" = 'demo-admin'
      LIMIT 1;

      INSERT INTO "FeeInstalment" (
        "id", "feeAccountId", "instalmentNumber", "dueDate", "amountPaise", "createdAt", "updatedAt"
      ) VALUES
      ('66666666-6666-4666-8666-666666666311', '66666666-6666-4666-8666-666666666301', 1, '2026-11-10', 500000, NOW(), NOW()),
      ('66666666-6666-4666-8666-666666666312', '66666666-6666-4666-8666-666666666301', 2, '2026-12-10', 500000, NOW(), NOW()),
      ('66666666-6666-4666-8666-666666666313', '66666666-6666-4666-8666-666666666301', 3, '2027-01-10', 500000, NOW(), NOW());

      INSERT INTO "FeeReminder" (
        "id", "feeAccountId", "instalmentId", "studentUserId", "triggerKind", "triggerDateIst", "dueDate", "unpaidPaise", "message", "createdAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666321',
        '66666666-6666-4666-8666-666666666301',
        '66666666-6666-4666-8666-666666666311',
        s."id",
        'OVERDUE',
        '2026-11-24',
        '2026-11-10',
        500000,
        'Fee Reminder: Instalment #1 of ₹5000.00 for Class 12 JEE Physical & Organic Chemistry (due 2026-11-10) is overdue. Please pay at the fee desk.',
        NOW()
      FROM "User" s
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
      LIMIT 1;

      DELETE FROM "Notification" WHERE "studentUserId" IN (
        SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001'
      );

      INSERT INTO "Notification" (
        "id", "studentUserId", "batchId", "kind", "title", "body", "link", "reference", "dedupeKey", "createdAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666401',
        s."id",
        b."id",
        'LIVE_NOW_CLASS',
        'Live Now: Electrochemistry — Faraday Laws Live Session',
        'Your teacher has started the live class. Tap to join the stream.',
        '/student/schedule',
        'ch3-live-1',
        'LIVE_NOW_CLASS:ch3-live-1',
        NOW() - INTERVAL '4 minutes'
      FROM "User" s, "Batch" b
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
        AND b."codeNormalized" = 'demo-jee-12a'
      LIMIT 1;

      INSERT INTO "Notification" (
        "id", "studentUserId", "batchId", "kind", "title", "body", "link", "reference", "dedupeKey", "createdAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666402',
        s."id",
        b."id",
        'UPCOMING_TEST',
        'Test Open: Electrochemistry MCQ Practice Test',
        'Electrochemistry MCQ Practice Test is now open for your batch.',
        '/student/assessments',
        'ch3-test-1',
        'UPCOMING_TEST:ch3-test-1',
        NOW() - INTERVAL '3 minutes'
      FROM "User" s, "Batch" b
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
        AND b."codeNormalized" = 'demo-jee-12a'
      LIMIT 1;

      INSERT INTO "Notification" (
        "id", "studentUserId", "batchId", "kind", "title", "body", "link", "reference", "dedupeKey", "createdAt"
      )
      SELECT
        '66666666-6666-4666-8666-666666666403',
        s."id",
        NULL,
        'FEE_REMINDER',
        'Fee Instalment #1 Reminder (₹5,000.00)',
        'Instalment #1 for Class 12 JEE Physical & Organic Chemistry is pending.',
        '/student/fees',
        'ch3-fee-1',
        'FEE_REMINDER:ch3-fee-1',
        NOW() - INTERVAL '2 minutes'
      FROM "User" s
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
      LIMIT 1;
    `);

    const CH = 'Chapter 3 • Student Mobile';
    const { context, page } = await createChapterSession(browser, {
      width: 390,
      height: 844,
      isMobile: true,
    });

    // 1. Student signs in on a 390x844 phone screen
    await page.goto('/sign-in');
    await showChapterTitleCardAndStartPause(
      page,
      'Chapter 3 of 5',
      'Student Mobile Learning Journey (390 × 844)',
      'Sign in on a phone screen, open Schedule, join the live class, take the MCQ test, view notifications, and check fee reminder',
    );
    await setCaption(
      page,
      CH,
      'Student Ananya Singh (DEMO-STU-1001) signs in on a 390×844 phone screen',
      1500,
      'Demo data pre-loaded',
    );
    await demoFill(page, page.getByLabel(/id \(student id \/ teacher id \/ username\)/i), 'DEMO-STU-1001', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/^password$/i), demoPassword, {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await demoClick(page, page.getByRole('button', { name: /sign in/i }), {
      chapter: CH,
      caption: 'Student lands on the mobile Home screen with single-row header and 2×2 quick tiles',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3200,
    });
    await expect(page.getByRole('heading', { name: /welcome to your learning space/i })).toBeVisible();
    await saveStepScreenshot(page, 'ch03-01-student-home-mobile.png', 2000);

    // 2. Student opens Schedule and joins the live class
    const bottomNav = page.getByRole('navigation', { name: 'Student navigation' });
    await demoClick(page, bottomNav.getByRole('link', { name: 'Schedule', exact: true }), {
      chapter: CH,
      caption: 'Student taps Schedule in the bottom bar to view today’s live class',
      afterPauseMs: 2800,
    });
    await expect(page.getByText('Electrochemistry — Faraday Laws Live Session').first()).toBeVisible();

    await demoClick(page, page.getByRole('button', { name: /join class/i }).first(), {
      chapter: CH,
      caption: 'Student taps "Join class" (Note: YouTube player is a stand-in picture, not the live stream)',
      tag: 'Stand-in YouTube picture',
      afterPauseMs: 4200,
    });
    await expect(
      page.locator('iframe[title*="Electrochemistry — Faraday Laws Live Session"]'),
    ).toBeVisible();
    await saveStepScreenshot(page, 'ch03-02-student-joined-live-class.png', 2500);

    // 3. Student opens Tests & Quizzes and takes the MCQ test
    await demoClick(page, bottomNav.getByRole('link', { name: 'Home', exact: true }), {
      chapter: CH,
      caption: 'Student returns to Home and taps the "Tests & Quizzes" tile',
      afterPauseMs: 2200,
    });
    await demoClick(
      page,
      page.getByTestId('welcome-quick-tiles').getByRole('link', { name: 'Tests & Quizzes' }),
      {
        chapter: CH,
        caption: 'Student views published assessments for her active batches',
        afterPauseMs: 2800,
      },
    );
    await expect(page.getByText('Electrochemistry MCQ Practice Test')).toBeVisible();

    await demoClick(page, page.getByRole('button', { name: /start assessment/i }).first(), {
      chapter: CH,
      caption: 'Student starts "Electrochemistry MCQ Practice Test" — answers autosave on tap',
      afterPauseMs: 3000,
    });
    await demoClick(page, page.getByText(/A\. 96500 C/i), {
      chapter: CH,
      caption: 'Student selects Option A for Question 1 (autosaved immediately)',
      afterPauseMs: 2500,
    });
    await demoClick(page, page.getByText(/B\. Zinc anode/i), {
      chapter: CH,
      caption: 'Student selects Option B for Question 2 and submits the test',
      afterPauseMs: 2500,
    });
    await saveStepScreenshot(page, 'ch03-03-student-taking-test.png', 1800);

    await demoClick(page, page.getByRole('button', { name: /submit assessment/i }), {
      chapter: CH,
      caption: 'Test submitted — result stays hidden until the teacher publishes results',
      afterPauseMs: 3500,
    });
    await expect(page.getByText(/result is pending teacher publication|result pending/i).first()).toBeVisible();

    // 4. Student taps the notification bell in the header
    await demoClick(page, page.getByRole('link', { name: /notifications/i }), {
      chapter: CH,
      caption: 'Student taps the notification bell icon in the header to view in-app alerts',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3200,
    });
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await saveStepScreenshot(page, 'ch03-04-student-notifications.png', 2000);

    const markReadBtn = page.getByRole('button', { name: /^mark read$/i }).first();
    if (await markReadBtn.isVisible()) {
      await demoClick(page, markReadBtn, {
        chapter: CH,
        caption: 'Student marks a notification as read and the unread badge count updates',
        afterPauseMs: 2500,
      });
    }

    // 5. Student opens Fees & Receipts and views the in-app fee reminder
    await demoClick(page, bottomNav.getByRole('link', { name: 'Home', exact: true }), {
      afterPauseMs: 2000,
    });
    await demoClick(
      page,
      page.getByTestId('welcome-quick-tiles').getByRole('link', { name: 'Fees & Receipts' }),
      {
        chapter: CH,
        caption: 'Student opens Fees & Receipts to view her fee reminder and instalment schedule',
        tag: 'Demo data pre-loaded',
        afterPauseMs: 3500,
      },
    );
    await expect(page.getByRole('heading', { name: /my fees & receipts/i })).toBeVisible();
    await expect(page.getByText(/Instalment #1/i).first()).toBeVisible();
    await saveStepScreenshot(page, 'ch03-05-student-fees-and-reminder.png', 1000);
    await page.waitForTimeout(CHAPTER_END_HOLD_MS);

    await finalizeChapterVideo(context, page, '03-student-mobile-learning-journey.webm');
  });

  test('Chapter 4: Manager records a cash and a UPI payment, opens and print-previews the receipt, then Admin reverses one payment', async ({
    browser,
  }) => {
    const { demoPassword } = assertNonProductionAndDemoSeedExists();

    // Prepare a clean ₹15,000 fee account (3 x ₹5,000 instalments) for DEMO-STU-1001 so Manager can record a CASH and a UPI payment
    runSql(`
      UPDATE "User" SET "mustChangePassword" = false WHERE "loginIdNormalized" IN ('demo-mgr-01', 'demo-admin');

      -- Use TRUNCATE because FeeLedgerEntry and FeePaymentAllocation have append-only BEFORE DELETE triggers
      TRUNCATE TABLE "FeeReceipt", "FeeReceiptCounter", "FeePaymentAllocation", "FeeLedgerEntry", "FeeReminder", "FeeInstalment", "FeeAccount" RESTART IDENTITY CASCADE;

      INSERT INTO "FeeAccount" (
        "id", "studentUserId", "courseId", "startMonth", "totalFeePaise", "instalmentCount", "dueDayOfMonth", "createdById", "createdAt", "updatedAt"
      )
      SELECT
        '77777777-7777-4777-8777-777777777101',
        s."id",
        c."id",
        '2026-11',
        1500000,
        3,
        10,
        a."id",
        NOW(),
        NOW()
      FROM "User" s, "Course" c, "User" a
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
        AND c."title" = 'Class 12 JEE Physical & Organic Chemistry'
        AND a."loginIdNormalized" = 'demo-admin'
      LIMIT 1;

      INSERT INTO "FeeInstalment" (
        "id", "feeAccountId", "instalmentNumber", "dueDate", "amountPaise", "createdAt", "updatedAt"
      ) VALUES
      ('77777777-7777-4777-8777-777777777111', '77777777-7777-4777-8777-777777777101', 1, '2026-11-10', 500000, NOW(), NOW()),
      ('77777777-7777-4777-8777-777777777112', '77777777-7777-4777-8777-777777777101', 2, '2026-12-10', 500000, NOW(), NOW()),
      ('77777777-7777-4777-8777-777777777113', '77777777-7777-4777-8777-777777777101', 3, '2027-01-10', 500000, NOW(), NOW());
    `);

    const CH = 'Chapter 4 • Fees & Reversal';
    const { context, page } = await createChapterSession(browser, { width: 1280, height: 720 });

    // 1. Manager signs in
    await page.goto('/sign-in');
    await showChapterTitleCardAndStartPause(
      page,
      'Chapter 4 of 5',
      'Manager Fee Payments, Receipt & Admin Reversal',
      'Manager records CASH and UPI payments, opens and print-previews the sequential receipt, and Admin reverses one payment',
    );
    await setCaption(
      page,
      CH,
      'Fee Desk Manager Rajesh Verma (DEMO-MGR-01) signs in to the Manager Portal',
      1500,
      'Demo data pre-loaded',
    );
    await demoFill(page, page.getByLabel(/id \(student id \/ teacher id \/ username\)/i), 'DEMO-MGR-01', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/^password$/i), demoPassword, {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await demoClick(page, page.getByRole('button', { name: /sign in/i }), {
      chapter: CH,
      caption: 'Manager sees the fees-only portal with pre-loaded student fee account and overdue lists',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3200,
    });
    await expect(
      page.getByRole('heading', { name: /fees, manual payments & receipts/i }),
    ).toBeVisible();
    await saveStepScreenshot(page, 'ch04-01-manager-portal.png', 2000);

    // 2. Manager records a CASH payment of ₹5,000.00 (500,000 paise)
    const ananyaFeeRow = page.locator('tr', { hasText: 'DEMO-STU-1001' });
    await demoClick(page, ananyaFeeRow.getByRole('button', { name: /record payment/i }), {
      chapter: CH,
      caption: 'Manager clicks "Record Payment" for Ananya Singh (Instalment #1: ₹5,000.00)',
      afterPauseMs: 2200,
    });
    await demoFill(page, page.getByLabel(/amount \(in paise\)/i), '500000', {
      afterPauseMs: 1200,
    });
    await page.getByLabel(/payment method/i).selectOption('CASH');
    await page.waitForTimeout(1000);
    await demoFill(page, page.getByLabel(/reference/i), 'CASH-COUNTER-101', {
      chapter: CH,
      caption: 'Manager selects CASH method, enters receipt note, and confirms payment',
      afterPauseMs: 1400,
    });
    await demoClick(page, page.getByRole('button', { name: /confirm payment/i }), {
      chapter: CH,
      caption: 'Sequential financial-year receipt is generated automatically for the CASH payment',
      afterPauseMs: 3500,
    });

    const receiptDialog = page.getByRole('dialog', { name: 'Fee Receipt' });
    await expect(receiptDialog).toBeVisible();
    await expect(receiptDialog).toContainText('CP/');
    await saveStepScreenshot(page, 'ch04-02-manager-cash-receipt.png', 2200);
    await demoClick(page, receiptDialog.getByRole('button', { name: /^close$/i }), {
      afterPauseMs: 2000,
    });

    // 3. Manager records a UPI payment of ₹5,000.00 (500,000 paise) and print-previews the receipt
    await demoClick(page, ananyaFeeRow.getByRole('button', { name: /record payment/i }), {
      chapter: CH,
      caption: 'Manager records a second payment of ₹5,000.00 via UPI',
      afterPauseMs: 2200,
    });
    await demoFill(page, page.getByLabel(/amount \(in paise\)/i), '500000', {
      afterPauseMs: 1200,
    });
    await page.getByLabel(/payment method/i).selectOption('UPI');
    await page.waitForTimeout(1000);
    await demoFill(page, page.getByLabel(/reference/i), 'UPI-UTR-6281940021', {
      chapter: CH,
      caption: 'Manager enters the UPI UTR reference and confirms the payment',
      afterPauseMs: 1400,
    });
    await demoClick(page, page.getByRole('button', { name: /confirm payment/i }), {
      chapter: CH,
      caption: 'Printable receipt opens with the black institute logo, address, phones, and balance',
      afterPauseMs: 3500,
    });
    await expect(receiptDialog).toBeVisible();
    await demoClick(page, receiptDialog.getByRole('button', { name: /print \/ save pdf/i }), {
      chapter: CH,
      caption: 'Manager triggers Print / Save PDF preview for the student receipt',
      afterPauseMs: 3000,
    });
    await saveStepScreenshot(page, 'ch04-03-manager-upi-receipt-print-preview.png', 2200);
    await demoClick(page, receiptDialog.getByRole('button', { name: /^close$/i }), {
      afterPauseMs: 2000,
    });

    // Manager opens Ledger & Receipts to show that Manager has no "Reverse Payment" button, then signs out
    await demoClick(page, ananyaFeeRow.getByRole('button', { name: /ledger & receipts/i }), {
      chapter: CH,
      caption: 'Manager views the append-only ledger (only Admin can reverse a posted payment)',
      afterPauseMs: 3000,
    });
    await demoClick(page, page.getByRole('button', { name: /sign out/i }), {
      chapter: CH,
      caption: 'Manager signs out; Admin now signs in to reverse the mistaken UPI entry',
      afterPauseMs: 2500,
    });

    // 4. Admin signs in and reverses one payment with a mandatory reason
    await demoFill(page, page.getByLabel(/id \(student id \/ teacher id \/ username\)/i), 'DEMO-ADMIN', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/^password$/i), demoPassword, {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await demoClick(page, page.getByRole('button', { name: /sign in/i }), {
      afterPauseMs: 3000,
    });
    await demoClick(page, page.getByRole('link', { name: 'Fees', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Fees and inspects Ananya Singh’s payment ledger',
      afterPauseMs: 2800,
    });
    const adminAnanyaRow = page.locator('tr', { hasText: 'DEMO-STU-1001' });
    await demoClick(page, adminAnanyaRow.getByRole('button', { name: /ledger & receipts/i }), {
      afterPauseMs: 2800,
    });
    await demoClick(page, page.getByRole('button', { name: /reverse payment/i }).first(), {
      chapter: CH,
      caption: 'Admin clicks "Reverse Payment" and enters a mandatory audit reason',
      afterPauseMs: 2200,
    });
    await demoFill(
      page,
      page.getByLabel(/mandatory reversal reason/i),
      'Duplicate UPI entry reported by fee desk; reversing second payment entry',
      { afterPauseMs: 1800 },
    );
    await demoClick(page, page.getByRole('button', { name: /confirm reversal/i }), {
      chapter: CH,
      caption: 'Reversal entry appended to ledger, receipt marked REVERSED, and balance restored',
      afterPauseMs: 3500,
    });
    await expect(page.getByRole('status')).toContainText(
      'Payment reversed and receipt marked REVERSED',
    );
    await saveStepScreenshot(page, 'ch04-04-admin-payment-reversed.png', 1000);
    await page.waitForTimeout(CHAPTER_END_HOLD_MS);

    await finalizeChapterVideo(
      context,
      page,
      '04-manager-payments-receipt-and-admin-reversal.webm',
    );
  });

  test('Chapter 5: Admin opens Reports, adds a feedback form link, shows Ranker candidates and a Ranker student weekly planner report', async ({
    browser,
  }) => {
    const { demoPassword } = assertNonProductionAndDemoSeedExists();

    // Seed published test results, teacher recommendation, and Ranker student weekly planner check-in + tasks
    runSql(`
      DELETE FROM "FeedbackFormLink" WHERE "title" = 'End-of-Module Student Feedback Form';
      DELETE FROM "RankerRecommendation" WHERE "note" LIKE '%Consistent top performance in Electrochemistry%';

      -- Ensure a published assessment with published results exists for Ranker candidates ranking
      INSERT INTO "Assessment" (
        "id", "batchId", "courseId", "createdById", "type", "title", "description",
        "status", "startAt", "endAt", "durationMinutes", "graceMinutes",
        "marksPerCorrect", "negativeMarkingEnabled", "negativeMarksPerWrong",
        "resultsPublished", "resultsPublishedAt", "createdAt", "updatedAt"
      )
      SELECT
        '88888888-8888-4888-8888-888888888101',
        b."id",
        c."id",
        t."id",
        'TEST',
        'JEE Physical Chemistry Benchmark Test',
        'Published result benchmark for Ranker Candidates',
        'CLOSED',
        NOW() - INTERVAL '2 days',
        NOW() - INTERVAL '1 day',
        60,
        15,
        4,
        false,
        0,
        true,
        NOW() - INTERVAL '1 day',
        NOW() - INTERVAL '2 days',
        NOW()
      FROM "Batch" b
      JOIN "BatchCourse" bc ON bc."batchId" = b."id"
      JOIN "Course" c ON c."id" = bc."courseId"
      JOIN "User" t ON t."loginIdNormalized" = 'demo-tch-101'
      WHERE b."codeNormalized" = 'demo-jee-12a'
      ON CONFLICT ("id") DO UPDATE SET "resultsPublished" = true;

      INSERT INTO "AssessmentQuestion" (
        "id", "assessmentId", "orderIndex", "prompt", "options", "correctOptionIndex", "marks", "createdAt", "updatedAt"
      ) VALUES (
        '88888888-8888-4888-8888-888888888111',
        '88888888-8888-4888-8888-888888888101',
        1,
        'Benchmark question 1',
        '["Option A", "Option B", "Option C", "Option D"]'::jsonb,
        0,
        20,
        NOW(),
        NOW()
      ) ON CONFLICT ("id") DO NOTHING;

      INSERT INTO "AssessmentAttempt" (
        "id", "assessmentId", "studentUserId", "attemptNumber", "status",
        "startedAt", "submittedAt", "totalQuestions", "totalMarks", "maxMarks", "positiveMarks",
        "correctCount", "wrongCount", "unattemptedCount", "negativeMarksDeducted", "isGraded", "createdAt", "updatedAt"
      )
      SELECT
        '88888888-8888-4888-8888-888888888121',
        '88888888-8888-4888-8888-888888888101',
        s."id",
        1,
        'SUBMITTED',
        NOW() - INTERVAL '2 days',
        NOW() - INTERVAL '2 days',
        1,
        20,
        20,
        20,
        1,
        0,
        0,
        0,
        true,
        NOW() - INTERVAL '2 days',
        NOW()
      FROM "User" s
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
      ON CONFLICT ("id") DO NOTHING;

      -- Pending Teacher Recommendation for DEMO-STU-1002 (Rohan Mishra)
      INSERT INTO "RankerRecommendation" (
        "id", "studentUserId", "teacherUserId", "batchId", "note",
        "averagePercentage", "publishedResultCount", "status", "createdAt", "updatedAt"
      )
      SELECT
        '88888888-8888-4888-8888-888888888201',
        s."id",
        t."id",
        b."id",
        'Consistent top performance in Electrochemistry problem sets and weekly quizzes.',
        85.0,
        2,
        'PENDING',
        NOW(),
        NOW()
      FROM "User" s, "User" t, "Batch" b
      WHERE s."loginIdNormalized" = 'demo-stu-1002'
        AND t."loginIdNormalized" = 'demo-tch-102'
        AND b."codeNormalized" = 'demo-brd-12b'
      LIMIT 1;

      -- Weekly Planner Check-in and Study Tasks for Ranker Student DEMO-STU-1001 (Ananya Singh)
      DELETE FROM "RankerTaskHistory" WHERE "taskId" IN (
        SELECT "id" FROM "RankerPlanTask" WHERE "studentUserId" IN (SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001')
      );
      DELETE FROM "RankerPlanTask" WHERE "studentUserId" IN (
        SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001'
      );
      DELETE FROM "RankerCheckInTopic" WHERE "checkInId" IN (
        SELECT "id" FROM "RankerWeeklyCheckIn" WHERE "studentUserId" IN (SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001')
      );
      DELETE FROM "RankerWeeklyCheckIn" WHERE "studentUserId" IN (
        SELECT "id" FROM "User" WHERE "loginIdNormalized" = 'demo-stu-1001'
      );

      INSERT INTO "RankerWeeklyCheckIn" (
        "id", "studentUserId", "weekStartDate", "weekEndDate",
        "monHours", "tueHours", "wedHours", "thuHours", "friHours", "satHours", "sunHours",
        "goalText", "nextTestDate", "createdAt", "updatedAt"
      )
      SELECT
        '88888888-8888-4888-8888-888888888301',
        s."id",
        '2026-11-30',
        '2026-12-06',
        2, 2, 2, 2, 2, 3, 2,
        'Master Nernst Equation, Faraday Laws & 120 JEE Advanced Electrochemistry PYQs',
        '2026-12-10',
        NOW(),
        NOW()
      FROM "User" s
      WHERE s."loginIdNormalized" = 'demo-stu-1001'
      LIMIT 1;

      INSERT INTO "RankerCheckInTopic" (
        "id", "checkInId", "sortOrder", "topicName", "level", "note"
      ) VALUES
      ('88888888-8888-4888-8888-888888888311', '88888888-8888-4888-8888-888888888301', 1, 'Nernst Equation & Concentration Cells', 'WEAK', 'Focus on log ratio sign conventions'),
      ('88888888-8888-4888-8888-888888888312', '88888888-8888-4888-8888-888888888301', 2, 'Kohlrausch Law & Molar Conductivity', 'OK', 'Practice limiting molar conductivity graphs'),
      ('88888888-8888-4888-8888-888888888313', '88888888-8888-4888-8888-888888888301', 3, 'Faraday Laws of Electrolysis', 'STRONG', 'End-of-week speed revision');

      INSERT INTO "RankerPlanTask" (
        "id", "checkInId", "studentUserId", "dayIndex", "dateIst", "sortOrder",
        "topicName", "level", "durationMinutes", "plannedMinutes", "isRevision", "reasonText", "status", "completedAt", "createdAt", "updatedAt"
      )
      SELECT
        '88888888-8888-4888-8888-888888888321',
        '88888888-8888-4888-8888-888888888301',
        s."id",
        0, '2026-11-30', 1,
        'Nernst Equation & Concentration Cells', 'WEAK', 60, 60, false,
        'Marked weak: extra practice time', 'COMPLETED', NOW(), NOW(), NOW()
      FROM "User" s WHERE s."loginIdNormalized" = 'demo-stu-1001' LIMIT 1;

      INSERT INTO "RankerPlanTask" (
        "id", "checkInId", "studentUserId", "dayIndex", "dateIst", "sortOrder",
        "topicName", "level", "durationMinutes", "plannedMinutes", "isRevision", "reasonText", "status", "completedAt", "createdAt", "updatedAt"
      )
      SELECT
        '88888888-8888-4888-8888-888888888322',
        '88888888-8888-4888-8888-888888888301',
        s."id",
        1, '2026-12-01', 1,
        'Kohlrausch Law & Molar Conductivity', 'OK', 60, 60, false,
        'Marked OK: balanced practice', 'COMPLETED', NOW(), NOW(), NOW()
      FROM "User" s WHERE s."loginIdNormalized" = 'demo-stu-1001' LIMIT 1;

      INSERT INTO "RankerPlanTask" (
        "id", "checkInId", "studentUserId", "dayIndex", "dateIst", "sortOrder",
        "topicName", "level", "durationMinutes", "plannedMinutes", "isRevision", "reasonText", "status", "createdAt", "updatedAt"
      )
      SELECT
        '88888888-8888-4888-8888-888888888323',
        '88888888-8888-4888-8888-888888888301',
        s."id",
        5, '2026-12-05', 1,
        'Faraday Laws of Electrolysis', 'STRONG', 45, 45, true,
        'Marked strong: end-of-week revision', 'PENDING', NOW(), NOW()
      FROM "User" s WHERE s."loginIdNormalized" = 'demo-stu-1001' LIMIT 1;
    `);

    const CH = 'Chapter 5 • Reports & Ranker';
    const { context, page } = await createChapterSession(browser, { width: 1280, height: 720 });

    // 1. Admin signs in
    await page.goto('/sign-in');
    await showChapterTitleCardAndStartPause(
      page,
      'Chapter 5 of 5',
      'Admin Reports, Feedback Forms & Ranker Planner',
      'Inspect Fee, Attendance, Tests, and People reports, publish a Google Form link, and review Ranker candidates & weekly study report',
    );
    await setCaption(
      page,
      CH,
      'Admin signs in to review Institute Reports, Feedback Forms, and Ranker Planner',
      1500,
      'Demo data pre-loaded',
    );
    await demoFill(page, page.getByLabel(/id \(student id \/ teacher id \/ username\)/i), 'DEMO-ADMIN', {
      afterPauseMs: 1200,
    });
    await demoFill(page, page.getByLabel(/^password$/i), demoPassword, {
      isPassword: true,
      afterPauseMs: 1200,
    });
    await demoClick(page, page.getByRole('button', { name: /sign in/i }), {
      afterPauseMs: 2800,
    });

    // 2. Admin opens Reports and views Fee Collection, Attendance, Tests & Results, and People tabs
    await demoClick(page, page.getByRole('link', { name: 'Reports', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Reports — viewing live Fee Collection net of reversals and method split',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3200,
    });
    await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
    await saveStepScreenshot(page, 'ch05-01-admin-reports-fees.png', 2000);

    await demoClick(page, page.getByRole('tab', { name: 'Attendance' }), {
      chapter: CH,
      caption: 'Admin switches to the Attendance report tab (per-batch attendance % and CSV export)',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 2800,
    });
    await demoClick(page, page.getByRole('tab', { name: 'Tests & Results' }), {
      chapter: CH,
      caption: 'Admin views the Tests & Results report tab (published assessments and batch averages)',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 2800,
    });
    await demoClick(page, page.getByRole('tab', { name: 'People' }), {
      chapter: CH,
      caption: 'Admin views the People report tab (active students per batch/course and staff counts)',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 2800,
    });

    // 3. Admin opens Feedback Forms and adds a Google Forms link
    await demoClick(page, page.getByRole('link', { name: 'Feedback Forms', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Feedback Forms to publish an official Google Form link to students',
      afterPauseMs: 2500,
    });
    await demoFill(page, page.getByLabel(/form title/i), 'End-of-Module Student Feedback Form', {
      afterPauseMs: 1200,
    });
    await demoFill(
      page,
      page.getByLabel(/google form url/i),
      'https://forms.gle/ChemPointModuleFeedback2026',
      {
        chapter: CH,
        caption: 'Only official https://forms.gle or docs.google.com/forms links are accepted',
        afterPauseMs: 1200,
      },
    );
    await demoFill(
      page,
      page.getByLabel(/description/i),
      'Share your feedback on Physical & Organic Chemistry live sessions and study sheets.',
      { afterPauseMs: 1200 },
    );
    await demoClick(page, page.getByRole('button', { name: /add feedback form/i }), {
      chapter: CH,
      caption: 'Feedback form link published — immediately visible on Student Home and Profile',
      afterPauseMs: 3000,
    });
    await expect(page.getByRole('status')).toContainText('End-of-Module Student Feedback Form');
    await saveStepScreenshot(page, 'ch05-02-feedback-form-added.png', 2000);

    // 4. Admin opens Batches -> views Ranker Candidates, approves Teacher Recommendation, and opens Ranker student's Weekly Planner Report
    await demoClick(page, page.getByRole('link', { name: 'Batches', exact: true }), {
      chapter: CH,
      caption: 'Admin opens Batches and scrolls to Ranker Candidates & Teacher Recommendations',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 2800,
    });
    const rankerHeading = page.getByRole('heading', {
      name: /ranker candidates, teacher recommendations & weekly reports/i,
    });
    await rankerHeading.scrollIntoViewIfNeeded();
    await page.waitForTimeout(2000);
    await saveStepScreenshot(page, 'ch05-03-ranker-candidates.png', 2000);

    const approveBtn = page.getByRole('button', { name: /^approve$/i }).first();
    if (await approveBtn.isVisible()) {
      await demoClick(page, approveBtn, {
        chapter: CH,
        caption: 'Admin approves the teacher’s Ranker Batch recommendation for Rohan Mishra',
        tag: 'Demo data pre-loaded',
        afterPauseMs: 2800,
      });
    }

    const ananyaCandidateRow = page.locator('tr', { hasText: 'DEMO-STU-1001' }).last();
    await demoClick(page, ananyaCandidateRow.getByRole('button', { name: /view weekly report/i }), {
      chapter: CH,
      caption: 'Admin opens Ranker student Ananya Singh’s deterministic Weekly Study Planner Report',
      tag: 'Demo data pre-loaded',
      afterPauseMs: 3500,
    });
    await expect(page.getByText(/Weekly Study Report — Ananya Singh/i)).toBeVisible();
    await expect(
      page.getByText(/Master Nernst Equation, Faraday Laws & 120 JEE Advanced Electrochemistry PYQs/i),
    ).toBeVisible();
    await saveStepScreenshot(page, 'ch05-04-ranker-weekly-planner-report.png', 1000);
    await page.waitForTimeout(CHAPTER_END_HOLD_MS);

    await finalizeChapterVideo(
      context,
      page,
      '05-admin-reports-feedback-and-ranker-planner.webm',
    );
  });
});
