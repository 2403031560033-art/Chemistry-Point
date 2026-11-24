import { resolve } from 'node:path';
import { restoreCompressedBackup } from './backup-db.js';

async function main() {
  const backupFile = process.argv[2] ?? process.env.BACKUP_FILE;
  const targetDbUrl = process.argv[3] ?? process.env.TARGET_DATABASE_URL ?? process.env.DATABASE_URL;

  if (!backupFile || !targetDbUrl) {
    console.error('Usage: npx tsx backend/scripts/restore-db.ts <path-to-backup.sql.gz> [TARGET_DATABASE_URL]');
    process.exit(1);
  }

  const resolvedFile = resolve(backupFile);
  console.log(`Restoring backup from ${resolvedFile}...`);
  await restoreCompressedBackup({
    backupFileGz: resolvedFile,
    targetDatabaseUrl: targetDbUrl,
  });
  console.log('Database restore completed successfully.');
}

void main().catch((err) => {
  console.error('Restore failed:', err);
  process.exit(1);
});
