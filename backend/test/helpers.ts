import { Writable } from 'node:stream';
import { PrismaClient, type Role, type UserStatus } from '@prisma/client';
import { Redis } from 'ioredis';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import type { Env } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { hashPassword } from '../src/lib/password.js';
import type { StorageProvider } from '../src/lib/supabase-storage.js';
import { normalizeLoginId } from '../src/modules/users/users.schemas.js';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_test?schema=public';

export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380/1';
export const TEST_JWT_SECRET = 'test-only-jwt-secret-key-at-least-32-chars-long-123456';

export function buildTestEnv(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'test',
    APP_ENV: 'test',
    PORT: 0,
    DATABASE_URL: TEST_DB_URL,
    REDIS_URL: TEST_REDIS_URL,
    JWT_ACCESS_SECRET: TEST_JWT_SECRET,
    ACCESS_TOKEN_TTL_SECONDS: 900,
    SESSION_TTL_DAYS: 7,
    DOMAIN: 'localhost:5173',
    APP_URL: undefined,
    CLIENT_ORIGIN: ['http://localhost:5173'],
    COOKIE_SECURE: false,
    COOKIE_DOMAIN: undefined,
    TRUST_PROXY: false,
    LOGIN_IP_MAX_FAILURES: 300,
    LOGIN_IP_WINDOW_SECONDS: 900,
    APP_TIMEZONE: 'Asia/Kolkata',
    LOG_LEVEL: 'silent',
    ...overrides,
  };
}

export interface TestHarness {
  app: Express;
  prisma: PrismaClient;
  redis: Redis;
  env: Env;
  logLines: string[];
  cleanup: () => Promise<void>;
  resetState: () => Promise<void>;
}

export async function createTestHarness(
  envOverrides: Partial<Env> = {},
  storageOverride?: StorageProvider,
): Promise<TestHarness> {
  const env = buildTestEnv(envOverrides);
  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });

  const logLines: string[] = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      logLines.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = createLogger(envOverrides.LOG_LEVEL ?? 'info', sink);

  const app = createApp({ env, logger, prisma, redis, storage: storageOverride });

  const resetState = async () => {
    logLines.length = 0;
    await redis.flushall();
    await prisma.$executeRaw`TRUNCATE TABLE "DeletedLoginId", "Notification", "FeedbackFormLink", "RankerTaskHistory", "RankerPlanTask", "RankerCheckInTopic", "RankerWeeklyCheckIn", "RankerRecommendation", "FeeReminder", "FeeReceipt", "FeeReceiptCounter", "FeePaymentAllocation", "FeeLedgerEntry", "FeeInstalment", "FeeAccount", "CourseFeePlan", "InstituteSettings", "SubjectiveGrade", "SubjectiveAnswerPhoto", "AssessmentAnswer", "AssessmentAttempt", "AssessmentReattemptGrant", "AssessmentQuestion", "Assessment", "AttendanceCorrection", "AttendanceRecord", "ClassJoin", "RecordedLecture", "StudyMaterial", "ClassSession", "Enrolment", "BatchTeacher", "BatchCourse", "Batch", "Course", "StudentProfile", "TeacherProfile", "Subject", "RefreshToken", "Session", "User", "AuditLog" RESTART IDENTITY CASCADE`;
  };

  const cleanup = async () => {
    await prisma.$disconnect();
    await redis.quit().catch(() => undefined);
  };

  return { app, prisma, redis, env, logLines, cleanup, resetState };
}

export async function seedUser(
  prisma: PrismaClient,
  opts: {
    role: Role;
    loginId: string;
    password: string;
    name?: string;
    status?: UserStatus;
    mustChangePassword?: boolean;
  },
) {
  const passwordHash = await hashPassword(opts.password);
  return prisma.user.create({
    data: {
      role: opts.role,
      status: opts.status ?? 'ACTIVE',
      loginId: opts.loginId,
      loginIdNormalized: normalizeLoginId(opts.loginId),
      name: opts.name ?? `${opts.role} ${opts.loginId}`,
      passwordHash,
      mustChangePassword: opts.mustChangePassword ?? false,
    },
  });
}

export function extractCookieValue(setCookieHeader: string[] | string | undefined, name: string): string | undefined {
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  for (const raw of list) {
    const first = raw.split(';')[0] ?? '';
    const eq = first.indexOf('=');
    if (eq > 0 && first.slice(0, eq).trim() === name) {
      return decodeURIComponent(first.slice(eq + 1));
    }
  }
  return undefined;
}
