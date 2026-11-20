import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  CLIENT_ORIGIN: z
    .string()
    .min(1, 'CLIENT_ORIGIN is required')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  COOKIE_SECURE: bool.optional(),
  COOKIE_DOMAIN: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined)),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v): boolean | number => {
      if (!v || v === 'false') return false;
      if (v === 'true') return true;
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 ? n : false;
    }),
  LOGIN_IP_MAX_FAILURES: z.coerce.number().int().min(10).default(300),
  LOGIN_IP_WINDOW_SECONDS: z.coerce.number().int().min(60).default(900),
  SUPABASE_URL: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      const cleaned = v
        .replace(/#.*$/, '')
        .trim()
        .replace(/^[<'"\s]+|[>'"\s/]+$/g, '');
      return cleaned || undefined;
    }),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      const cleaned = v
        .replace(/#.*$/, '')
        .trim()
        .replace(/^[<'"\s]+|[>'"\s]+$/g, '');
      return cleaned || undefined;
    }),
  SUPABASE_BUCKET_MATERIALS: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      const cleaned = v
        .replace(/#.*$/, '')
        .trim()
        .replace(/^[<'"\s]+|[>'"\s]+$/g, '');
      return cleaned || undefined;
    }),
  APP_TIMEZONE: z.string().default('Asia/Kolkata'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = Omit<z.infer<typeof envSchema>, 'COOKIE_SECURE'> & { COOKIE_SECURE: boolean };

export class EnvError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment configuration:\n  - ${problems.join('\n  - ')}`);
    this.name = 'EnvError';
  }
}

/** Parse and validate configuration. Throws EnvError listing every problem (values are never printed). */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new EnvError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const e = parsed.data;
  const cookieSecure = e.COOKIE_SECURE ?? e.NODE_ENV === 'production';
  if (e.NODE_ENV === 'production' && !cookieSecure) {
    throw new EnvError(['COOKIE_SECURE: must be true in production']);
  }
  return { ...e, COOKIE_SECURE: cookieSecure };
}

let cached: Env | undefined;
export function getEnv(): Env {
  cached ??= loadEnv();
  return cached;
}
