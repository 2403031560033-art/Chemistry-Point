#!/usr/bin/env bash
# CoachingOS — PostgreSQL Restore Script (Linux / VPS)
set -euo pipefail

BACKUP_FILE="${1:-}"
TARGET_URL="${2:-${TARGET_DATABASE_URL:-${DATABASE_URL:-}}}"

if [ -z "${BACKUP_FILE}" ] || [ -z "${TARGET_URL}" ]; then
  echo "Usage: ./scripts/restore-db.sh <path-to-backup.sql.gz> [TARGET_DATABASE_URL]" >&2
  exit 1
fi

if [ ! -f "${BACKUP_FILE}" ]; then
  echo "ERROR: Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

CLEAN_TARGET_URL="${TARGET_URL%%\?schema=*}"
echo "[$(date -u +%FT%TZ)] Restoring ${BACKUP_FILE} into target database..."
gunzip -c "${BACKUP_FILE}" | psql --dbname="${CLEAN_TARGET_URL}" -v ON_ERROR_STOP=1
echo "[$(date -u +%FT%TZ)] Restore completed successfully."
