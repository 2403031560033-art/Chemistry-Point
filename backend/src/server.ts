import { createApp } from './app.js';
import { EnvError, loadEnv } from './config/env.js';
import { startBackgroundJobs } from './jobs.js';
import { createLogger } from './lib/logger.js';
import { disconnectPrisma, getPrisma } from './lib/prisma.js';
import { disconnectRedis, getRedis } from './lib/redis.js';
import { createStorageFromEnv } from './lib/supabase-storage.js';

async function main() {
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

  const logger = createLogger(env.LOG_LEVEL);
  const prisma = getPrisma();
  const storage = createStorageFromEnv(env);
  const deps = {
    env,
    logger,
    prisma,
    redis: getRedis(env.REDIS_URL),
    storage,
  };
  const app = createApp(deps);

  // Start repeatable BullMQ background jobs together with the server unless disabled
  const jobs =
    process.env.DISABLE_EMBEDDED_WORKERS === 'true'
      ? null
      : await startBackgroundJobs({
          redisUrl: env.REDIS_URL,
          prisma,
          storage,
          logger,
        });

  const server = app.listen(env.PORT, () =>
    logger.info({ port: env.PORT }, 'CoachingOS API listening'),
  );

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close(async () => {
      await Promise.allSettled([
        jobs?.close(),
        disconnectPrisma(),
        disconnectRedis(),
      ]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main();
