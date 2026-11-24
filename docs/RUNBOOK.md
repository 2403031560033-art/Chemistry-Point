# CoachingOS — Operations Runbook (`docs/RUNBOOK.md`)

This runbook explains how to operate, restart, update, roll back, and recover **CoachingOS** for **Chemistry Point** (`Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi`).

All commands below assume you are logged into the Linux server via SSH and inside `/opt/coachingos` (where `docker-compose.prod.yml` and `.env.production` live).

---

## 1. Check System Health

1. **Check all running containers:**
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production ps
   ```
   You should see `postgres`, `redis`, `backend`, `worker`, and `caddy` with status `Up (healthy)`.

2. **Check API liveness and database/Redis readiness:**
   ```bash
   curl -fsS https://YOUR_DOMAIN/api/v1/health
   curl -fsS https://YOUR_DOMAIN/api/v1/ready
   ```
   Both commands must return `"ok": true`.

3. **View recent logs (last 100 lines):**
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production logs --tail=100 backend worker caddy
   ```

---

## 2. Restart Services

- **Restart the API and background worker (zero database downtime):**
  ```bash
  docker compose -f docker-compose.prod.yml --env-file .env.production restart backend worker
  ```
- **Restart the entire stack (including PostgreSQL, Redis, and Caddy):**
  ```bash
  docker compose -f docker-compose.prod.yml --env-file .env.production restart
  ```

---

## 3. Deploy a New Update

Always take a database backup immediately before deploying an update:

```bash
# 1. Take a pre-deploy database backup
./scripts/backup-db.sh

# 2. Record the current Git commit hash so you can roll back if needed
git rev-parse --short HEAD

# 3. Pull the new release and build the frontend & containers
git pull origin main
npm ci
npm run build
docker compose -f docker-compose.prod.yml --env-file .env.production build backend worker

# 4. Run any new Prisma database migrations and restart services
docker compose -f docker-compose.prod.yml --env-file .env.production up -d

# 5. Verify readiness
curl -fsS https://YOUR_DOMAIN/api/v1/ready
```

---

## 4. Roll Back a Deployment

If a deployment fails or causes an issue:

1. **Code-only rollback (no destructive schema change):**
   ```bash
   git checkout <PREVIOUS_COMMIT_HASH>
   npm ci
   npm run build
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build backend worker
   curl -fsS https://YOUR_DOMAIN/api/v1/ready
   ```

2. **Full rollback (code + database restore from the pre-deploy backup):**
   Follow **Section 5 (Restore Database from a Backup)** below using the backup file created in Step 1 of the deployment, then check out the previous commit and start `backend` and `worker`.

---

## 5. Backups & Database Restore (`14 Daily + 8 Weekly` Retention)

### How Daily Backups Work
- CoachingOS creates a compressed PostgreSQL dump (`coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz`) every night using `scripts/backup-db.sh` (or `npm run backup:db`).
- Retention is enforced automatically:
  - **14 daily** backups are kept (the latest 14 days).
  - **8 weekly** backups are kept (one snapshot per ISO week for 8 weeks beyond the 14-day window).
  - Older archives are pruned automatically.
- **Off-server copy (mandatory):** Set `OFFSITE_RCLONE_DEST` (for example, `r2:chemistrypoint-db-backups` or `b2:chemistrypoint-db-backups`) in the root crontab so every nightly `.sql.gz` file is immediately copied off the server.

> [!IMPORTANT]
> **Supabase Storage files vs. PostgreSQL backups:**
> Study materials (PDF/DOCX/PPTX/images) and subjective test answer photos are stored in your private **Supabase Storage** bucket (`SUPABASE_BUCKET_MATERIALS=materials`; the bucket name is only whatever the `SUPABASE_BUCKET_MATERIALS` env variable holds), **not** inside the PostgreSQL database dump. PostgreSQL stores the file metadata, grades, marks, and storage paths, while Supabase manages the underlying object storage durability.

### Step-by-Step Database Restore
1. **Stop the API and background worker** so no new writes occur during restore:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production stop backend worker
   ```
2. **Download the backup file from off-server storage** (if not already in `./backups/`):
   ```bash
   rclone copy r2:chemistrypoint-db-backups/coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz ./backups/
   ```
3. **Test or run the restore:**
   ```bash
   # Load DATABASE_URL from .env.production and restore the archive
   set -a && source .env.production && set +a
   ./scripts/restore-db.sh ./backups/coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz
   ```
   *(On Windows or without bash: `npm run restore:db -- --file ./backups/coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz`)*
4. **Verify that append-only triggers on AuditLog, FeeLedgerEntry, and FeePaymentAllocation are active:**
   ```bash
   psql "$DATABASE_URL" -c "SELECT tgname FROM pg_trigger WHERE tgname IN ('audit_log_immutable','fee_ledger_entry_immutable','fee_payment_allocation_immutable');"
   ```
   All 3 triggers must be listed.
5. **Start the API and background worker:**
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production start backend worker
   curl -fsS https://YOUR_DOMAIN/api/v1/ready
   ```

---

## 6. Rotate Secrets (`JWT_ACCESS_SECRET`, `POSTGRES_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY`)

### A. Rotate `JWT_ACCESS_SECRET`
1. Generate a new 64-character random secret:
   ```bash
   openssl rand -hex 32
   ```
2. Update `JWT_ACCESS_SECRET` in `.env.production`.
3. Recreate the `backend` container:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d backend
   ```
   *(All users with an active 15-minute access token will automatically refresh via their refresh cookie or be asked to sign in again.)*

### B. Rotate `SUPABASE_SERVICE_ROLE_KEY`
1. Generate/roll the service role key in the Supabase Dashboard (`Project Settings → API`).
2. Update `SUPABASE_SERVICE_ROLE_KEY` in `.env.production`.
3. Recreate `backend` and `worker`:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d backend worker
   ```

---

## 7. Admin Password Recovery (When All Admins Are Locked Out)

Because CoachingOS has no email password-reset provider in Version 1, if the last Admin forgets their password, recover it from the server terminal using the built-in recovery CLI:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec backend \
  node dist/scripts/admin-recover.js --login MAIN-ADMIN --password "NewTemp#Password99"
```

What this command does:
- Resets the password for `MAIN-ADMIN` to `NewTemp#Password99`.
- Revokes all active sessions for that Admin.
- Marks `mustChangePassword = true` so the Admin is required to choose a new personal password immediately upon signing in.
- Writes an immutable `ADMIN_RECOVERED_BY_CLI` entry to `AuditLog`.

---

## 8. What to Do If Redis or the Background Worker Stops

### What happens while Redis or the Worker is down?
- **If the Worker (`worker`) stops:**
  - The main website and API remain up.
  - Background jobs pause until the worker starts again:
    1. Expired test attempts are still auto-submitted on-the-fly when a student opens or submits the attempt, or when the teacher views/publishes results, even while the 60-second background sweep is paused.
    2. Daily fee reminders, 5-minute upcoming class/test notification sweeps, 60-day/120-day subjective answer-photo cleanup, and 90-day notification cleanup wait until the worker resumes.
- **If Redis (`redis`) stops:**
  - `/api/v1/ready` returns `503 Service Unavailable`.
  - Login IP rate-limiting fails open (logs a warning and still allows valid users to sign in so classes are not disrupted).
  - Background jobs pause until Redis is back up.

### How to recover Redis and the Worker:
```bash
# 1. Start Redis and the Worker
docker compose -f docker-compose.prod.yml --env-file .env.production up -d redis worker

# 2. Check worker logs to confirm all 5 BullMQ repeatable schedulers registered
docker compose -f docker-compose.prod.yml --env-file .env.production logs --tail=50 worker
```
Because every background job uses a deterministic BullMQ scheduler ID and database uniqueness constraints (`FeeReminder(instalmentId, triggerDateIst)` and `Notification(studentUserId, dedupeKey)`), restarting Redis or the Worker will **never** create duplicate fee reminders or duplicate student notifications.
