export interface DemoSafetyCheckOptions {
  databaseUrl: string;
  appEnv?: string;
  nodeEnv?: string;
  allowDemoReset?: string;
  demoPassword?: string;
}

export interface ParsedDemoSafetyResult {
  databaseUrl: string;
  host: string;
  dbName: string;
  appEnv: string;
  demoPassword: string;
}

const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const ALLOWED_LOCAL_DB_NAME_PATTERN = /(^|[_-])(demo|dev|e2e)($|[_-])/i;

export function isLocalDatabaseHost(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    return ALLOWED_LOCAL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Resolves the demo account password from `DEMO_PASSWORD`.
 * Default `Demo#Pass99` is allowed ONLY on a local database (`localhost` or `127.0.0.1`).
 * On any non-local / staging database, a custom `DEMO_PASSWORD` (different from `Demo#Pass99`) is required.
 */
export function resolveDemoPassword(opts: {
  databaseUrl: string;
  demoPassword?: string;
}): string {
  const raw = (opts.demoPassword ?? '').trim();
  const isLocal = isLocalDatabaseHost(opts.databaseUrl);
  if (!isLocal) {
    if (!raw || raw === 'Demo#Pass99') {
      throw new Error(
        'DEMO_PASSWORD_REQUIRED_ON_NON_LOCAL_DB: A non-local or staging database requires a custom DEMO_PASSWORD (default Demo#Pass99 is allowed only on localhost or 127.0.0.1).',
      );
    }
    return raw;
  }
  return raw || 'Demo#Pass99';
}

/**
 * Shared safety guard for both `demo:reset` and `demo:record`:
 * 1. Refuses unless `APP_ENV` is not `production` (and `NODE_ENV` is not `production` without `APP_ENV=staging`).
 * 2. Refuses unless `ALLOW_DEMO_RESET=true` is explicitly set.
 * 3. Refuses unless `DEMO_DATABASE_URL` host is `localhost` or `127.0.0.1`.
 * 4. Refuses unless the database name is a local `demo`, `dev`, or `e2e` database name (never `prod`).
 * 5. Resolves `DEMO_PASSWORD` (defaulting to `Demo#Pass99` only on a local database).
 */
export function assertDemoExecutionSafety(opts: DemoSafetyCheckOptions): ParsedDemoSafetyResult {
  const appEnv = (opts.appEnv ?? 'development').trim().toLowerCase();
  const nodeEnv = (opts.nodeEnv ?? 'development').trim().toLowerCase();

  if (appEnv === 'production' || (nodeEnv === 'production' && appEnv !== 'staging')) {
    throw new Error(
      'DEMO_REFUSED_IN_PRODUCTION: Demo scripts must NEVER run when APP_ENV=production.',
    );
  }

  if ((opts.allowDemoReset ?? '').trim().toLowerCase() !== 'true') {
    throw new Error(
      'DEMO_REFUSED_MISSING_ALLOW_FLAG: ALLOW_DEMO_RESET=true must be set to run demo:reset or demo:record.',
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(opts.databaseUrl);
  } catch {
    throw new Error(
      'DEMO_REFUSED_INVALID_DB_URL: DEMO_DATABASE_URL is missing or is not a valid URL.',
    );
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (!ALLOWED_LOCAL_HOSTS.has(host)) {
    throw new Error(
      `DEMO_REFUSED_NON_LOCAL_HOST: DEMO_DATABASE_URL host must be localhost or 127.0.0.1 (got "${host}").`,
    );
  }

  const dbName = parsedUrl.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  if (!dbName || /prod/i.test(dbName) || !ALLOWED_LOCAL_DB_NAME_PATTERN.test(dbName)) {
    throw new Error(
      `DEMO_REFUSED_INVALID_DB_NAME: Database name "${dbName}" must be a local demo, dev, or e2e database name.`,
    );
  }

  const demoPassword = resolveDemoPassword({
    databaseUrl: opts.databaseUrl,
    demoPassword: opts.demoPassword,
  });

  return {
    databaseUrl: opts.databaseUrl,
    host,
    dbName,
    appEnv,
    demoPassword,
  };
}
