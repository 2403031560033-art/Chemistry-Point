#!/usr/bin/env bash
# CoachingOS — Daily Compressed PostgreSQL Backup Script (Linux / VPS Cron)
# Retention: 14 daily copies + 8 weekly (Sunday) copies, plus optional off-server rclone/scp upload.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/coachingos}"
DAILY_DIR="${BACKUP_DIR}/daily"
WEEKLY_DIR="${BACKUP_DIR}/weekly"
mkdir -p "${DAILY_DIR}" "${WEEKLY_DIR}"

STAMP="$(date -u +%Y-%m-%d_%H%M%S)"
DAY_OF_WEEK="$(date -u +%u)" # 7 = Sunday
CLEAN_DB_URL="${DATABASE_URL%%\?schema=*}"
DAILY_FILE="${DAILY_DIR}/coachingos_backup_${STAMP}.sql.gz"

echo "[$(date -u +%FT%TZ)] Creating compressed PostgreSQL dump: ${DAILY_FILE}"
pg_dump --dbname="${CLEAN_DB_URL}" --no-owner --no-acl --clean --if-exists | gzip -9 > "${DAILY_FILE}"

if [ ! -s "${DAILY_FILE}" ]; then
  echo "ERROR: Backup file is empty: ${DAILY_FILE}" >&2
  exit 1
fi

# Copy Sunday dump to weekly folder
if [ "${DAY_OF_WEEK}" = "7" ]; then
  cp "${DAILY_FILE}" "${WEEKLY_DIR}/coachingos_weekly_${STAMP}.sql.gz"
fi

# Retention: keep newest 14 daily backups and newest 8 weekly backups
ls -1t "${DAILY_DIR}"/coachingos_backup_*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t "${WEEKLY_DIR}"/coachingos_weekly_*.sql.gz 2>/dev/null | tail -n +9 | xargs -r rm -f

# Optional off-server copy (e.g. rclone copy to Cloudflare R2 / Backblaze B2 / S3 / remote SSH host)
if [ -n "${OFFSITE_RCLONE_DEST:-}" ]; then
  echo "[$(date -u +%FT%TZ)] Syncing backups off-server to ${OFFSITE_RCLONE_DEST}"
  rclone sync "${BACKUP_DIR}" "${OFFSITE_RCLONE_DEST}"
fi

echo "[$(date -u +%FT%TZ)] Backup complete."
