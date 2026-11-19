import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Env } from './config/env.js';

/** Everything a request handler needs. Passed explicitly (no hidden globals) so tests can build isolated apps. */
export interface AppDeps {
  env: Env;
  logger: Logger;
  prisma: PrismaClient;
  redis: Redis;
}
