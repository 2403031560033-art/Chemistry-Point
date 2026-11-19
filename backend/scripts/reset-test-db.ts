import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://coachingos:coachingos_local_only@localhost:5433/coachingos_test?schema=public';

execFileSync('npx', ['prisma', 'migrate', 'reset', '--force', '--skip-seed', '--schema', '../prisma/schema.prisma'], {
  cwd: resolve(dir, '..'),
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, DATABASE_URL: testDbUrl },
});
