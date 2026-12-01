import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDemoExecutionSafety } from './demo-safety.js';

const demoDir = dirname(fileURLToPath(import.meta.url));
const frontendRoot = resolve(demoDir, '..');
const repoRoot = resolve(demoDir, '../..');
const backendRoot = resolve(repoRoot, 'backend');
const videosOutDir = resolve(repoRoot, 'demo-videos');

const demoDbUrl =
  process.env.DEMO_DATABASE_URL ??
  process.env.E2E_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_e2e?schema=public';

const totalStartMs = Date.now();

let safety;
try {
  safety = assertDemoExecutionSafety({
    databaseUrl: demoDbUrl,
    appEnv: process.env.APP_ENV,
    nodeEnv: process.env.NODE_ENV,
    allowDemoReset: process.env.ALLOW_DEMO_RESET,
    demoPassword: process.env.DEMO_PASSWORD,
  });
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const rawYoutubeId = (process.env.DEMO_YOUTUBE_ID ?? '').trim();
if (!/^[A-Za-z0-9_-]{11}$/.test(rawYoutubeId) || rawYoutubeId === 'DEMO_VIDEO1') {
  console.warn(
    `[demo:record:all] WARNING: DEMO_YOUTUBE_ID is not set to a real 11-character YouTube video ID (current value: "${rawYoutubeId || '<unset>'}"). The recording will use the stand-in preview picture.`,
  );
}

process.stdout.write(
  `[demo:record:all] Step 1/3: Resetting local demo database (${safety.host}/${safety.dbName})...\n`,
);

execFileSync(
  'npx',
  ['prisma', 'db', 'execute', '--schema', '../prisma/schema.prisma', '--stdin'],
  {
    cwd: backendRoot,
    env: { ...process.env, DATABASE_URL: safety.databaseUrl },
    input:
      'TRUNCATE TABLE "DeletedLoginId", "Notification", "FeedbackFormLink", "RankerTaskHistory", "RankerPlanTask", "RankerCheckInTopic", "RankerWeeklyCheckIn", "RankerRecommendation", "FeeReminder", "FeeReceipt", "FeeReceiptCounter", "FeePaymentAllocation", "FeeLedgerEntry", "FeeInstalment", "FeeAccount", "CourseFeePlan", "InstituteSettings", "SubjectiveGrade", "SubjectiveAnswerPhoto", "AssessmentAnswer", "AssessmentAttempt", "AssessmentReattemptGrant", "AssessmentQuestion", "Assessment", "AttendanceCorrection", "AttendanceRecord", "ClassJoin", "RecordedLecture", "StudyMaterial", "ClassSession", "Enrolment", "BatchTeacher", "BatchCourse", "Batch", "Course", "StudentProfile", "TeacherProfile", "Subject", "RefreshToken", "Session", "User", "AuditLog" RESTART IDENTITY CASCADE;',
    shell: true,
  },
);

process.stdout.write('[demo:record:all] Step 2/3: Running seed:demo...\n');

execFileSync('npx', ['tsx', 'src/scripts/seed-demo.ts'], {
  cwd: backendRoot,
  env: {
    ...process.env,
    NODE_ENV: 'development',
    APP_ENV: 'development',
    DATABASE_URL: safety.databaseUrl,
    DEMO_PASSWORD: safety.demoPassword,
    REDIS_URL: process.env.E2E_REDIS_URL ?? 'redis://localhost:6380/2',
    JWT_ACCESS_SECRET: 'e2e-only-jwt-secret-key-at-least-32-chars-long-99887766',
    CLIENT_ORIGIN: 'http://localhost:5173',
  },
  shell: true,
  stdio: 'inherit',
});

process.stdout.write('[demo:record:all] Step 3/3: Recording Chapters 1 to 5 in order...\n');

execFileSync(
  'npx',
  ['playwright', 'test', '--config=playwright.demo.config.ts', '--grep=Chapter'],
  {
    cwd: frontendRoot,
    env: {
      ...process.env,
      ALLOW_DEMO_RESET: 'true',
      DEMO_DATABASE_URL: safety.databaseUrl,
      DEMO_PASSWORD: safety.demoPassword,
    },
    shell: true,
    stdio: 'inherit',
  },
);

const totalElapsedSeconds = ((Date.now() - totalStartMs) / 1000).toFixed(1);
const webmFiles = readdirSync(videosOutDir)
  .filter((f) => f.endsWith('.webm'))
  .sort();

process.stdout.write(`\n[demo:record:all] Completed all 5 chapters in ${totalElapsedSeconds}s:\n`);
for (const file of webmFiles) {
  const fullPath = resolve(videosOutDir, file);
  const bytes = statSync(fullPath).size;
  const mb = (bytes / (1024 * 1024)).toFixed(2);
  process.stdout.write(`  - ${file}: ${mb} MB (${bytes} bytes)\n`);
}
