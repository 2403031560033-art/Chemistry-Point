# CoachingOS — Operations Runbook (`docs/RUNBOOK.md`)

This runbook explains how to operate, restart, update, roll back, switch domains, transition from staging to production, and recover **CoachingOS** for **Chemistry Point** (`Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi`).

All commands below assume you are logged into the Linux server via SSH as the `deploy` user and inside `/opt/coachingos` (where `docker-compose.prod.yml`, `deploy.sh`, and `.env.production` live).

> [!CAUTION]
> **STRICT STAGING DATA RULE:** **No real student data may be put on the staging server.** While `APP_ENV=staging`, use only synthetic/demo data (`seed:demo`). Before entering real student accounts, fees, or test records, follow **Section 5 (Wipe Staging and Switch to Production)** below.

---

## 1. Check System Health & Run Smoke Test

1. **Run the automated HTTPS smoke test (checks `/api/v1/ready`, `/sign-in`, CSP & security headers, staging `noindex`/`robots.txt`, and `/brand/logo-brown.png`):**
   ```bash
   bash scripts/smoke-test.sh
   ```

2. **Check all running containers:**
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production ps
   ```
   You should see `postgres`, `redis`, `backend`, `worker`, and `caddy` with status `Up (healthy)`.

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

## 3. Deploy a New Update (`bash deploy.sh`)

Run the included deployment script (calling `bash deploy.sh` works even if the executable bit is missing):
```bash
bash deploy.sh
```
What `bash deploy.sh` does automatically:
1. Records the current Git commit SHA for rollback and takes a pre-deploy database snapshot in `./backups/`.
2. Pulls the latest code (`git pull --ff-only`).
3. Builds the static frontend (`npm ci && npm run build -w frontend`) and Docker images.
4. Applies any pending Prisma migrations (`prisma migrate deploy`).
5. Restarts the services (`backend`, `worker`, `caddy`).
6. Runs `bash scripts/smoke-test.sh` against `https://${DOMAIN}`.

---

## 4. Roll Back a Deployment

If a deployment or smoke test fails, roll back using the previous commit SHA printed by `bash deploy.sh`:

1. **Code-only rollback (no destructive schema change):**
   ```bash
   git checkout <PREVIOUS_COMMIT_HASH>
   npm ci && npm run build -w frontend
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build backend worker caddy
   bash scripts/smoke-test.sh
   ```

2. **Full rollback (code + database restore from the pre-deploy backup):**
   Follow **Section 6 (Restore Database from a Backup)** below using the backup file created in `./backups/` at the start of `bash deploy.sh`, then check out `<PREVIOUS_COMMIT_HASH>` and restart `backend`, `worker`, and `caddy`.

---

## 5. Domain Switch & Staging-to-Production Checklists

### A. Moving from the `sslip.io` Hostname to a Real Domain (with Cloudflare DNS)

1. **Point Cloudflare DNS to the server:**
   - In Cloudflare DNS, add an `A` record for `portal.chemistrypoint.in` → `<YOUR_SERVER_IPV4>`.
   - Start with **DNS only (grey cloud)** so Caddy immediately obtains its Let's Encrypt certificate. *(If you turn on the Cloudflare orange-cloud proxy later, set Cloudflare SSL/TLS mode to **Full (strict)**.)*
2. **Verify DNS resolution:**
   ```bash
   dig +short portal.chemistrypoint.in
   ```
3. **Change only `DOMAIN` in `.env.production`:**
   ```dotenv
   DOMAIN=portal.chemistrypoint.in
   ```
4. **Apply the domain change and run the smoke test:**
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml up -d backend worker caddy
   bash scripts/smoke-test.sh
   ```

### B. Wipe Staging and Switch to Production

1. **Stop the application services:**
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml stop backend worker caddy
   ```
2. **Drop the staging demo database and recreate an empty database:**
   ```bash
   set -a && source .env.production && set +a
   docker compose --env-file .env.production -f docker-compose.prod.yml exec postgres \
     psql -U "${POSTGRES_USER:-coachingos}" -d postgres -v ON_ERROR_STOP=1 \
     -c "DROP DATABASE IF EXISTS \"${POSTGRES_DB:-coachingos_prod}\" WITH (FORCE);" \
     -c "CREATE DATABASE \"${POSTGRES_DB:-coachingos_prod}\" OWNER \"${POSTGRES_USER:-coachingos}\";"
   ```
   *(Also delete any demo files uploaded to your Supabase Storage bucket during staging.)*
3. **Set `APP_ENV=production` (and your real `DOMAIN`) in `.env.production`:**
   ```dotenv
   APP_ENV=production
   DOMAIN=portal.chemistrypoint.in
   ```
4. **Run migrations and start services:**
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate
   docker compose --env-file .env.production -f docker-compose.prod.yml up -d backend worker caddy
   ```
5. **Bootstrap the real first Admin account:**
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml exec backend \
     node dist/scripts/admin-bootstrap.js \
     --login "CP-ADMIN-01" \
     --name "Chemistry Point Admin" \
     --password "ChangeMe#FirstLogin99"
   ```
6. **Confirm `seed:demo` is refused and run the smoke test:**
   ```bash
   # Must fail with DEMO_SEED_REFUSED_IN_PRODUCTION:
   docker compose --env-file .env.production -f docker-compose.prod.yml exec backend \
     npx tsx src/scripts/seed-demo.ts

   # Must pass with no X-Robots-Tag: noindex header:
   bash scripts/smoke-test.sh
   ```

---

## 6. Backups & Database Restore (`14 Daily + 8 Weekly` Retention)

### How Daily Backups Work
- CoachingOS creates a compressed PostgreSQL dump (`coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz`) every night using `scripts/backup-db.sh` (or `npm run backup:db`).
- Retention is enforced automatically:
  - **14 daily** backups are kept (the latest 14 days).
  - **8 weekly** backups are kept (one snapshot per ISO week for 8 weeks beyond the 14-day window).
  - Older archives are pruned automatically.
- **Off-server copy (mandatory):** Set `OFFSITE_RCLONE_DEST` (for example, `r2:chemistrypoint-db-backups` or `b2:chemistrypoint-db-backups`) in the crontab so every nightly `.sql.gz` file is immediately copied off the server.

> [!IMPORTANT]
> **Supabase Storage files vs. PostgreSQL backups:**
> Study materials (PDF/DOCX/PPTX/images) and subjective test answer photos are stored in your private **Supabase Storage** bucket (`SUPABASE_BUCKET_MATERIALS=materials`), **not** inside the PostgreSQL database dump. PostgreSQL stores the file metadata, grades, marks, and storage paths, while Supabase manages the underlying object storage durability.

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
   set -a && source .env.production && set +a
   ./scripts/restore-db.sh ./backups/coachingos_backup_YYYY-MM-DD_HHMMSS.sql.gz
   ```
4. **Verify that append-only triggers on AuditLog, FeeLedgerEntry, and FeePaymentAllocation are active:**
   ```bash
   psql "$DATABASE_URL" -c "SELECT tgname FROM pg_trigger WHERE tgname IN ('audit_log_immutable','fee_ledger_entry_immutable','fee_payment_allocation_immutable');"
   ```
   All 3 triggers must be listed.
5. **Start the API and background worker and run the smoke test:**
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production start backend worker
   bash scripts/smoke-test.sh
   ```

---

## 7. Rotate Secrets (`JWT_ACCESS_SECRET`, `POSTGRES_PASSWORD`, `SUPABASE_SERVICE_ROLE_KEY`)

### A. Rotate `JWT_ACCESS_SECRET`
1. Generate a new random secret:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
2. Update `JWT_ACCESS_SECRET` in `.env.production`.
3. Recreate the `backend` container:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d backend
   ```

### B. Rotate `SUPABASE_SERVICE_ROLE_KEY`
1. Generate/roll the service role key in the Supabase Dashboard (`Project Settings → API`).
2. Update `SUPABASE_SERVICE_ROLE_KEY` in `.env.production`.
3. Recreate `backend` and `worker`:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d backend worker
   ```

---

## 8. Admin Password Recovery (When All Admins Are Locked Out)

If the last Admin forgets their password, recover it from the server terminal using the built-in recovery CLI:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec backend \
  node dist/scripts/admin-recover.js --login MAIN-ADMIN --password "NewTemp#Password99"
```

---

## 9. What to Do If Redis or the Background Worker Stops

- **If the Worker (`worker`) stops:** The main website and API remain up; expired test attempts still auto-submit on the fly, while scheduled sweeps wait until the worker restarts.
- **If Redis (`redis`) stops:** `/api/v1/ready` returns `503`; login IP rate-limiting fails open so students can still sign in.
- **Recovery command:**
  ```bash
  docker compose -f docker-compose.prod.yml --env-file .env.production up -d redis worker
  docker compose -f docker-compose.prod.yml --env-file .env.production logs --tail=50 worker
  ```
