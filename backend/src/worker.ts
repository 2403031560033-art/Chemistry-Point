import { EnvError, loadEnv } from './config/env.js';
import { startBackgroundJobs } from './jobs.js';
import { createLogger } from './lib/logger.js';
import { disconnectPrisma, getPrisma } from './lib/prisma.js';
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

  const jobs = await startBackgroundJobs({
    redisUrl: env.REDIS_URL,
    prisma,
    storage,
    logger,
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down standalone BullMQ worker');
    await Promise.allSettled([jobs.close(), disconnectPrisma()]);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void main();
