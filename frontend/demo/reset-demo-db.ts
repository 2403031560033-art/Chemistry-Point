import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDemoExecutionSafety } from './demo-safety.js';

const demoDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(demoDir, '../../backend');
const demoDbUrl =
  process.env.DEMO_DATABASE_URL ??
  process.env.E2E_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_e2e?schema=public';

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

process.stdout.write(
  `[demo:reset] Verified local demo database (${safety.host}/${safety.dbName}). Resetting and running seed:demo...\n`,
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
});

process.stdout.write('[demo:reset] Demo seed data is ready for npm run demo:record.\n');
