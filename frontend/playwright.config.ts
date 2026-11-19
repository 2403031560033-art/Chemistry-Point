import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
    channel: 'msedge',
  },
  webServer: [
    {
      command: 'npx tsx ../backend/src/server.ts',
      port: 5000,
      reuseExistingServer: !process.env.CI,
      env: {
        NODE_ENV: 'development',
        PORT: '5000',
        DATABASE_URL:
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
      },
    },
    {
      command: 'npm run dev -- --port 5173',
      port: 5173,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
