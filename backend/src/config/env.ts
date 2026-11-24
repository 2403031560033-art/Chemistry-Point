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

/** Known placeholder or development secret substrings that must NEVER be used in production. */
const DISALLOWED_PROD_SECRET_PATTERNS = [
  /^change_me/i,
  /^dev[-_]/i,
  /^test[-_]/i,
  /coachingos_local_only/i,
  /coachingos-test-secret/i,
  /coachingos-dev-secret/i,
  /secret_of_at_least_32_chars/i,
  /^your[-_]/i,
];

function isWeakOrDevSecret(value: string): boolean {
  const trimmed = value.trim();
  if (DISALLOWED_PROD_SECRET_PATTERNS.some((rx) => rx.test(trimmed))) {
    return true;
  }
  // Reject trivial single-character repeated strings (e.g. "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
  if (new Set(trimmed).size < 6) {
    return true;
  }
  return false;
}

/** Parse and validate configuration. Throws EnvError listing every problem (values are never printed). */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new EnvError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const e = parsed.data;
  const cookieSecure = e.COOKIE_SECURE ?? e.NODE_ENV === 'production';

  if (e.NODE_ENV === 'production') {
    const prodProblems: string[] = [];
    if (!cookieSecure) {
      prodProblems.push('COOKIE_SECURE: must be true in production');
    }
    if (isWeakOrDevSecret(e.JWT_ACCESS_SECRET)) {
      prodProblems.push('JWT_ACCESS_SECRET: development or placeholder secret is not allowed in production');
    }
    if (e.SUPABASE_SERVICE_ROLE_KEY && isWeakOrDevSecret(e.SUPABASE_SERVICE_ROLE_KEY)) {
      prodProblems.push('SUPABASE_SERVICE_ROLE_KEY: development or placeholder key is not allowed in production');
    }
    for (const origin of e.CLIENT_ORIGIN) {
      let parsedOrigin: URL | null = null;
      try {
        parsedOrigin = new URL(origin);
      } catch {
        parsedOrigin = null;
      }
      if (!parsedOrigin || parsedOrigin.protocol !== 'https:' || origin === '*') {
        prodProblems.push(`CLIENT_ORIGIN: must use https:// in production (got invalid or non-https origin)`);
        break;
      }
    }
    if (prodProblems.length > 0) {
      throw new EnvError(prodProblems);
    }
  }

  return { ...e, COOKIE_SECURE: cookieSecure };
}

let cached: Env | undefined;
export function getEnv(): Env {
  cached ??= loadEnv();
  return cached;
}
