import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const cfgDir = dirname(fileURLToPath(import.meta.url));

function readRootStorageEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const raw = readFileSync(resolve(cfgDir, '../.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0) {
        const k = trimmed.slice(0, eq).trim();
        if (
          k === 'SUPABASE_URL' ||
          k === 'SUPABASE_SERVICE_ROLE_KEY' ||
          k === 'SUPABASE_BUCKET_MATERIALS'
        ) {
          out[k] = trimmed
            .slice(eq + 1)
            .replace(/#.*$/, '')
            .trim()
            .replace(/^[<'"\s]+|[>'"\s]+$/g, '');
        }
      }
    }
  } catch {
    // Ignore when .env is absent
  }
  return out;
}

const rootStorageEnv = readRootStorageEnv();

/**
 * Dedicated Playwright configuration for recording automated demo videos (`npm run demo:record`).
 * Isolated in `./demo` so it is NEVER executed by `npm test`, `npm run test:e2e`, or CI.
 */
export default defineConfig({
  testDir: './demo',
  testMatch: /demo-videos\.spec\.ts/,
  timeout: 360_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
    channel: 'msedge',
    launchOptions: {
      slowMo: 400,
    },
  },
  webServer: [
    {
      command: 'npx tsx ../backend/src/server.ts',
      port: 5000,
      reuseExistingServer: !process.env.CI,
      env: {
        NODE_ENV: 'development',
        APP_ENV: process.env.APP_ENV ?? 'development',
        PORT: '5000',
        DATABASE_URL:
          process.env.DEMO_DATABASE_URL ??
          process.env.E2E_DATABASE_URL ??
          'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_e2e?schema=public',
        REDIS_URL: process.env.E2E_REDIS_URL ?? 'redis://localhost:6380/2',
        JWT_ACCESS_SECRET: 'e2e-only-jwt-secret-key-at-least-32-chars-long-99887766',
        ACCESS_TOKEN_TTL_SECONDS: '900',
        SESSION_TTL_DAYS: '7',
        CLIENT_ORIGIN: 'http://localhost:5173',
        COOKIE_SECURE: 'false',
        LOGIN_IP_MAX_FAILURES: '300',
        LOGIN_IP_WINDOW_SECONDS: '900',
        APP_TIMEZONE: 'Asia/Kolkata',
        LOG_LEVEL: 'warn',
        ...rootStorageEnv,
      },
    },
    {
      command: 'npm run dev -- --port 5173',
      port: 5173,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
