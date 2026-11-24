import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createGunzip, createGzip } from 'node:zlib';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

export interface BackupRetentionResult {
  createdFile: string;
  keptDaily: string[];
  keptWeekly: string[];
  prunedFiles: string[];
}

export function resolvePgBin(tool: 'pg_dump' | 'psql' | 'createdb' | 'dropdb'): string {
  const winDefault = `C:\\Program Files\\PostgreSQL\\18\\bin\\${tool}.exe`;
  if (process.platform === 'win32' && existsSync(winDefault)) {
    return winDefault;
  }
  return tool;
}

/**
 * Applies the 14-daily + 8-weekly retention policy to backup files named
 * `coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz` inside `backupDir`.
 *
 * - Keeps the newest 14 daily backup files (one per distinct YYYY-MM-DD date, plus any same-day latest).
 * - Keeps up to 8 weekly backup files (Sundays or oldest representative per ISO week) beyond the 14-day window.
 * - Deletes older files not in the kept set.
 */
export function pruneBackupsWithRetention(
  backupDir: string,
  opts: { keepDaily?: number; keepWeekly?: number } = {},
): { keptDaily: string[]; keptWeekly: string[]; prunedFiles: string[] } {
  const keepDaily = opts.keepDaily ?? 14;
  const keepWeekly = opts.keepWeekly ?? 8;

  if (!existsSync(backupDir)) {
    return { keptDaily: [], keptWeekly: [], prunedFiles: [] };
  }

  const files = readdirSync(backupDir)
    .filter((f) => /^coachingos_backup_\d{4}-\d{2}-\d{2}_\d{6}\.sql\.gz$/.test(f))
    .sort()
    .reverse(); // newest first by timestamp in filename

  const keptDaily: string[] = [];
  const keptWeekly: string[] = [];
  const seenWeekKeys = new Set<string>();

  for (const file of files) {
    const match = /^coachingos_backup_(\d{4}-\d{2}-\d{2})_\d{6}\.sql\.gz$/.exec(file);
    if (!match) continue;
    const ymd = match[1]!;

    if (keptDaily.length < keepDaily) {
      keptDaily.push(file);
      continue;
    }

    // Group older backups by ISO year-week so we retain up to 8 weekly snapshots
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y!, m! - 1, d!));
    const dayNum = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
    const weekKey = `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

    if (!seenWeekKeys.has(weekKey) && keptWeekly.length < keepWeekly) {
      seenWeekKeys.add(weekKey);
      keptWeekly.push(file);
    }
  }

  const keepSet = new Set([...keptDaily, ...keptWeekly]);
  const prunedFiles: string[] = [];

  for (const file of files) {
    if (!keepSet.has(file)) {
      const full = join(backupDir, file);
      try {
        unlinkSync(full);
        prunedFiles.push(file);
      } catch {
        /* ignore if already removed */
      }
    }
  }

  return { keptDaily, keptWeekly, prunedFiles };
}

/**
 * Runs a compressed PostgreSQL dump (`pg_dump --no-owner --no-acl --clean --if-exists`)
 * to `<backupDir>/coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz` and applies the 14-daily / 8-weekly retention policy.
 */
export async function createCompressedBackup(params: {
  databaseUrl: string;
  backupDir: string;
  now?: Date;
  keepDaily?: number;
  keepWeekly?: number;
}): Promise<BackupRetentionResult> {
  mkdirSync(params.backupDir, { recursive: true });
  const now = params.now ?? new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');

  const baseName = `coachingos_backup_${y}-${m}-${d}_${hh}${mm}${ss}`;
  const rawSqlPath = join(params.backupDir, `${baseName}.sql`);
  const gzPath = join(params.backupDir, `${baseName}.sql.gz`);

  // Strip Prisma's `?schema=public` query param because pg_dump / psql expect a standard libpq URI
  const cleanDbUrl = params.databaseUrl.replace(/\?schema=[^&]+$/, '');
  const pgDumpBin = resolvePgBin('pg_dump');

  execFileSync(
    pgDumpBin,
    [
      '--dbname',
      cleanDbUrl,
      '--no-owner',
      '--no-acl',
      '--clean',
      '--if-exists',
      '--file',
      rawSqlPath,
    ],
    { stdio: 'pipe' },
  );

  await pipeline(
    createReadStream(rawSqlPath),
    createGzip({ level: 9 }),
    createWriteStream(gzPath),
  );
  unlinkSync(rawSqlPath);

  const stat = statSync(gzPath);
  if (stat.size === 0) {
    throw new Error('Generated backup archive is empty.');
  }

  const retention = pruneBackupsWithRetention(params.backupDir, {
    keepDaily: params.keepDaily,
    keepWeekly: params.keepWeekly,
  });

  return {
    createdFile: gzPath,
    ...retention,
  };
}

/**
 * Restores a `.sql.gz` backup produced by `createCompressedBackup` into `targetDatabaseUrl`.
 */
export async function restoreCompressedBackup(params: {
  backupFileGz: string;
  targetDatabaseUrl: string;
}): Promise<void> {
  if (!existsSync(params.backupFileGz)) {
    throw new Error(`Backup file not found: ${params.backupFileGz}`);
  }

  const tempSqlPath = `${params.backupFileGz}.restore-tmp.sql`;
  await pipeline(
    createReadStream(params.backupFileGz),
    createGunzip(),
    createWriteStream(tempSqlPath),
  );

  const cleanTargetUrl = params.targetDatabaseUrl.replace(/\?schema=[^&]+$/, '');
  const psqlBin = resolvePgBin('psql');

  try {
    execFileSync(
      psqlBin,
      ['--dbname', cleanTargetUrl, '-v', 'ON_ERROR_STOP=1', '--file', tempSqlPath],
      { stdio: 'pipe' },
    );
  } finally {
    if (existsSync(tempSqlPath)) {
      unlinkSync(tempSqlPath);
    }
  }
}

// CLI entry point when invoked directly (`npx tsx backend/scripts/backup-db.ts`)
if (process.argv[1] && resolve(process.argv[1]).endsWith('backup-db.ts')) {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('ERROR: DATABASE_URL environment variable is required.');
    process.exit(1);
  }
  const outDir = resolve(process.env.BACKUP_DIR ?? join(dirname(process.argv[1]), '../../backups'));
  createCompressedBackup({ databaseUrl: dbUrl, backupDir: outDir })
    .then((res) => {
      console.log(`Backup created: ${res.createdFile}`);
      console.log(
        `Retention summary: keptDaily=${res.keptDaily.length}, keptWeekly=${res.keptWeekly.length}, pruned=${res.prunedFiles.length}`,
      );
      if (process.env.OFFSITE_SYNC_CMD) {
        writeFileSync(join(outDir, 'LATEST_BACKUP.txt'), `${res.createdFile}\n`, 'utf8');
      }
    })
    .catch((err) => {
      console.error('Backup failed:', err);
      process.exit(1);
    });
}
