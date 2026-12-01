import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']).optional(),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  DOMAIN: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined)),
  APP_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined)),
  CLIENT_ORIGIN: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').map((o) => o.trim()).filter(Boolean) : [])),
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

export type AppEnv = 'development' | 'test' | 'staging' | 'production';
export type Env = Omit<
  z.infer<typeof envSchema>,
  'COOKIE_SECURE' | 'CLIENT_ORIGIN' | 'APP_ENV'
> & {
  APP_ENV: AppEnv;
  CLIENT_ORIGIN: string[];
  COOKIE_SECURE: boolean;
};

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
  const appEnv: AppEnv = e.APP_ENV ?? (e.NODE_ENV === 'production' ? 'production' : e.NODE_ENV);
  const isProdGrade = e.NODE_ENV === 'production' || appEnv === 'production' || appEnv === 'staging';
  const cookieSecure = e.COOKIE_SECURE ?? isProdGrade;

  let clientOrigins = e.CLIENT_ORIGIN;
  if (clientOrigins.length === 0) {
    if (e.DOMAIN) {
      const rawDomain = e.DOMAIN.replace(/\/+$/, '');
      clientOrigins = [/^https?:\/\//i.test(rawDomain) ? rawDomain : `https://${rawDomain}`];
    } else if (e.APP_URL) {
      const rawUrl = e.APP_URL.replace(/\/+$/, '');
      clientOrigins = [/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`];
    }
  }
  if (clientOrigins.length === 0) {
    throw new EnvError(['CLIENT_ORIGIN: CLIENT_ORIGIN or DOMAIN is required']);
  }

  let normalizedDomain = e.DOMAIN
    ? e.DOMAIN.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
    : undefined;
  if (!normalizedDomain && clientOrigins[0]) {
    try {
      normalizedDomain = new URL(clientOrigins[0]).host;
    } catch {
      normalizedDomain = undefined;
    }
  }

  if (isProdGrade) {
    const prodProblems: string[] = [];
    if (!cookieSecure) {
      prodProblems.push('COOKIE_SECURE: must be true in production/staging');
    }
    if (isWeakOrDevSecret(e.JWT_ACCESS_SECRET)) {
      prodProblems.push('JWT_ACCESS_SECRET: development or placeholder secret is not allowed in production/staging');
    }
    if (e.SUPABASE_SERVICE_ROLE_KEY && isWeakOrDevSecret(e.SUPABASE_SERVICE_ROLE_KEY)) {
      prodProblems.push('SUPABASE_SERVICE_ROLE_KEY: development or placeholder key is not allowed in production/staging');
    }
    for (const origin of clientOrigins) {
      let parsedOrigin: URL | null = null;
      try {
        parsedOrigin = new URL(origin);
      } catch {
        parsedOrigin = null;
      }
      if (!parsedOrigin || parsedOrigin.protocol !== 'https:' || origin === '*') {
        prodProblems.push(`CLIENT_ORIGIN: must use https:// in production/staging (got invalid or non-https origin)`);
        break;
      }
    }
    if (prodProblems.length > 0) {
      throw new EnvError(prodProblems);
    }
  }

  return {
    ...e,
    APP_ENV: appEnv,
    DOMAIN: normalizedDomain,
    CLIENT_ORIGIN: clientOrigins,
    COOKIE_SECURE: cookieSecure,
  };
}

let cached: Env | undefined;
export function getEnv(): Env {
  cached ??= loadEnv();
  return cached;
}
