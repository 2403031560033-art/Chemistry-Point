# CoachingOS — Production Deployment Guide (`docs/DEPLOYMENT.md`)

This guide covers building, configuring, and deploying **CoachingOS** on a single small Linux server (VPS) using Docker Compose and Caddy (automatic HTTPS), or with a managed PostgreSQL database.

---

## 1. What the Client (Chemistry Point) Must Provide Before Go-Live

1. **Domain Name & DNS Access:**
   - A domain or subdomain (for example, `portal.chemistrypoint.in`) pointed to the server's public IPv4/IPv6 address via DNS `A` / `AAAA` records.
2. **Linux Server (VPS):**
   - Ubuntu 22.04 LTS or Debian 12 (minimum **2 vCPU, 4 GB RAM, 40 GB SSD** for ~300 students, because YouTube carries all live and recorded video traffic).
   - Inbound firewall ports open: `22/tcp` (SSH), `80/tcp` (HTTP for Let's Encrypt certificate challenge), and `443/tcp` & `443/udp` (HTTPS).
   - PostgreSQL (`5432`) and Redis (`6379`) must **never** be exposed to the public internet.
3. **Supabase Project (Private Storage Bucket):**
   - A Supabase project in the Mumbai (`ap-south-1`) region.
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a **private** bucket (for example, `SUPABASE_BUCKET_MATERIALS=materials`; the bucket name is simply whatever the `SUPABASE_BUCKET_MATERIALS` environment variable holds, with public access OFF).
4. **Off-Server Backup Bucket:**
   - Any S3-compatible bucket (Cloudflare R2, Backblaze B2, or AWS S3) configured with `rclone` to receive the nightly `.sql.gz` PostgreSQL backups.
5. **YouTube Channel (for Teachers):**
   - Configured for **Unlisted** live streaming and recorded lectures, with **"Allow embedding"** turned ON.

---

## 2. Production Architecture Files Included in This Repository

| File | Purpose |
|---|---|
| `backend/Dockerfile` | Multi-stage Node 22 production container for the Express API (`dist/server.js`) with `/api/v1/ready` healthcheck and `DISABLE_EMBEDDED_WORKERS=true`. |
| `backend/Dockerfile.worker` | Multi-stage Node 22 production container for the standalone BullMQ background worker (`dist/worker.js`). |
| `docker-compose.prod.yml` | Single-server production stack: `postgres` (PostgreSQL 16), `redis` (Redis 7 with `--maxmemory-policy noeviction`), `migrate` (`npx prisma migrate deploy`), `backend`, `worker`, and `caddy`, with JSON log rotation on every service. |
| `deploy/Caddyfile` | Automatic Let's Encrypt HTTPS, reverse proxy for `/api/v1/*`, static SPA hosting for `/srv/frontend`, and strict `Content-Security-Policy` headers. |
| `.env.production.example` | Complete template of required production environment variables (placeholders only). |
| `scripts/backup-db.sh` & `scripts/restore-db.sh` | Nightly compressed PostgreSQL backup (`14 daily + 8 weekly` retention + `rclone` off-server sync) and restore scripts. |

---

## 3. Step-by-Step First Deployment Guide

### Step 1: Configure DNS Records
In your domain registrar's DNS panel, create:
- `A` record: `portal.chemistrypoint.in` → `<YOUR_SERVER_IPV4>`
- *(Optional)* `AAAA` record: `portal.chemistrypoint.in` → `<YOUR_SERVER_IPV6>`

Wait until `dig +short portal.chemistrypoint.in` returns your server IP.

### Step 2: Set Up the Private Supabase Storage Bucket
1. Log into [Supabase Dashboard](https://supabase.com/dashboard) and create a project in `ap-south-1` (Mumbai).
2. Open **Storage → Buckets → New Bucket**:
   - Name: `materials` *(the bucket name is only whatever the `SUPABASE_BUCKET_MATERIALS` env variable holds; if missing, the backend also auto-creates that private bucket on first upload)*
   - **Public bucket:** **OFF (Private)** (CoachingOS generates 5-minute signed URLs on the backend after checking role and batch permissions).
3. Open **Project Settings → API** and copy:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **`service_role` secret key** (keep this strictly on the server; never put it in `VITE_*` or frontend files).

### Step 3: Prepare `.env.production` on the Server
```bash
git clone <YOUR_REPO_URL> /opt/coachingos
cd /opt/coachingos
cp .env.production.example .env.production
chmod 600 .env.production
```
Edit `.env.production` and fill in real values:
- `APP_DOMAIN=portal.chemistrypoint.in`
- `CLIENT_ORIGIN=https://portal.chemistrypoint.in`
- `POSTGRES_PASSWORD=<strong random password>`
- `JWT_ACCESS_SECRET=<output of: openssl rand -hex 32>`
- `SUPABASE_URL=https://<project-ref>.supabase.co`
- `SUPABASE_HOST=<project-ref>.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY=<your service_role key>`
- `SUPABASE_BUCKET_MATERIALS=materials` *(the bucket name is only whatever this env variable holds)*

> [!WARNING]
> When `NODE_ENV=production`, the backend startup validator (`backend/src/config/env.ts`) **refuses to boot** if `JWT_ACCESS_SECRET` matches any default/dev string, if `COOKIE_SECURE` is `false`, or if `CLIENT_ORIGIN` contains any non-HTTPS URL.

### Step 4: Build the Frontend Bundle
```bash
npm ci
npm run db:generate
npm run build
```
Verify that `frontend/dist/index.html` exists and contains zero backend secrets.

### Step 5: Launch the Production Stack (Database, Redis, Migrations, API, Worker, Caddy HTTPS)
```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```
- The `migrate` service automatically waits for PostgreSQL to become healthy and runs `npx prisma migrate deploy --schema prisma/schema.prisma`.
- The `backend` and `worker` services wait for `migrate` to exit with code `0` before starting.
- `caddy` automatically obtains a Let's Encrypt TLS certificate for `APP_DOMAIN` and serves the site over HTTPS.

Verify readiness:
```bash
curl -fsS https://portal.chemistrypoint.in/api/v1/health
curl -fsS https://portal.chemistrypoint.in/api/v1/ready
```

### Step 6: Create the First Admin Account (`admin:bootstrap`)
CoachingOS has no hardcoded default admin account in production. Run the one-time bootstrap CLI inside the running backend container:
```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec backend \
  node dist/scripts/admin-bootstrap.js \
  --login "CP-ADMIN-01" \
  --name "Chemistry Point Admin" \
  --password "ChangeMe#FirstLogin99"
```
Then open `https://portal.chemistrypoint.in/sign-in`, sign in as `CP-ADMIN-01`, and complete the mandatory password change screen.

> [!NOTE]
> `admin:bootstrap` only runs when no Admin account exists yet. If an Admin already exists, it refuses to run.

### Step 7: Schedule Nightly Off-Server Backups
Add a daily cron job (at 02:30 AM IST) on the server:
```bash
crontab -e
```
Add:
```cron
30 2 * * * cd /opt/coachingos && set -a && . /opt/coachingos/.env.production && set +a && OFFSITE_RCLONE_DEST="r2:chemistrypoint-db-backups" /opt/coachingos/scripts/backup-db.sh >> /var/log/coachingos-backup.log 2>&1
```

---

## 4. Managed PostgreSQL Database Alternative

If you prefer a **Managed PostgreSQL** service (such as Supabase Postgres, Neon, AWS RDS, or DigitalOcean Managed Databases) instead of running the `postgres` container in `docker-compose.prod.yml`:

1. Ensure the managed PostgreSQL database uses TLS (`?sslmode=require`) and allows your server's IP.
2. In `docker-compose.prod.yml` (or your environment override), set `DATABASE_URL` on `migrate`, `backend`, and `worker` to your managed PostgreSQL connection string:
   ```text
   DATABASE_URL=postgresql://USER:PASSWORD@MANAGED_HOST:5432/coachingos_prod?schema=public&sslmode=require
   ```
3. You can still run `./scripts/backup-db.sh` on the server to maintain your own independent 14-daily / 8-weekly `.sql.gz` backups in addition to the cloud provider's snapshots.

---

## 5. Exact Start Commands Reference (Without Docker)

### Option A: Single-Process Deployment (API + Embedded BullMQ Workers)
```bash
npm run start -w backend
```
*(Equivalent direct command: `node backend/dist/server.js`)*

### Option B: Separate API & Worker Processes (Used by `docker-compose.prod.yml`)
```bash
# 1. API process (disable embedded workers):
DISABLE_EMBEDDED_WORKERS=true npm run start -w backend

# 2. Dedicated BullMQ worker process:
npm run worker:prod -w backend
```
*(Equivalent direct command: `node backend/dist/worker.js`)*

---

## 6. Repeatable BullMQ Jobs & Restart Safety

All five repeatable jobs use `queue.upsertJobScheduler(schedulerId, { every }, { name, data })` in `backend/src/jobs.ts`:

| Queue | Deterministic Scheduler ID | Cadence | Idempotency Guarantee on Restart |
|---|---|---|---|
| `assessment-auto-submit` | `assessment-auto-submit-every-1m` | Every 60 s | Redis scheduler upserted in-place by ID; DB update is conditional on `status = 'IN_PROGRESS'`. |
| `subjective-photo-cleanup` | `subjective-photo-cleanup-daily` | Every 24 h | Redis scheduler upserted in-place by ID; queries only `deletedAt IS NULL` (60d after `resultsPublishedAt` or 120d after `endAt` if unpublished). |
| `fee-reminder-queue` | `fee-reminder-daily` | Every 24 h | Redis scheduler upserted in-place by ID; `FeeReminder` enforces `@@unique([instalmentId, triggerDateIst])` and `Notification` enforces `@@unique([studentUserId, dedupeKey])`. |
| `student-notification-sweep` | `student-notification-sweep-every-5m` | Every 5 m | Redis scheduler upserted in-place by ID; `Notification` enforces `@@unique([studentUserId, dedupeKey])` (`UPCOMING_CLASS:<id>`, `LIVE_NOW_CLASS:<id>`, `UPCOMING_TEST:<id>`, `QUIZ_OPENED:<id>`). |
| `student-notification-cleanup` | `student-notification-cleanup-daily` | Every 24 h | Redis scheduler upserted in-place by ID; `deleteMany` on `createdAt < now - 90 days` is idempotent. |

---

## 7. Security Headers Sent by the Frontend Host (`deploy/Caddyfile`)

Caddy sends the following security headers on all frontend responses:
- **`Content-Security-Policy`:**
  ```text
  default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://{$SUPABASE_HOST}; connect-src 'self' https://{$SUPABASE_HOST}; frame-src https://www.youtube-nocookie.com; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
  ```
- **`X-Content-Type-Options`:** `nosniff`
- **`Referrer-Policy`:** `strict-origin-when-cross-origin`
- **`X-Frame-Options`:** `DENY`
- **`Strict-Transport-Security`:** `max-age=31536000; includeSubDomains`

---

## 8. Run the Load Test on the Real Server

Before opening the portal to students (and using a separate test database `coachingos_test` so production data is never touched), run the 300-student API load test directly on the real VPS to verify its real CPU, RAM, and disk I/O capacity:

### 1. Exact Command
```bash
# 1. Create and migrate the dedicated coachingos_test database on the server
TEST_DATABASE_URL="postgresql://coachingos:${POSTGRES_PASSWORD}@localhost:5432/coachingos_test?schema=public"
psql "postgresql://coachingos:${POSTGRES_PASSWORD}@localhost:5432/postgres" -c "CREATE DATABASE coachingos_test;" || true
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy --schema prisma/schema.prisma

# 2. Run the 300-student API load test against coachingos_test
TEST_DATABASE_URL="$TEST_DATABASE_URL" \
TEST_REDIS_URL="redis://localhost:6379/1" \
npx tsx backend/scripts/load-test.ts

# 3. Drop the temporary test database when finished
psql "postgresql://coachingos:${POSTGRES_PASSWORD}@localhost:5432/postgres" -c "DROP DATABASE IF EXISTS coachingos_test;"
```

### 2. What to Compare Against the Laptop Numbers
Compare the JSON summary output from the server against the single-laptop baseline:
- **Scenario A1 (300-student Login wave, Argon2id 19 MiB `t=2`, `concurrency=12`):** Laptop baseline `p50 = 152.77 ms`, `p95 = 184.07 ms`, `0` errors.
- **Scenario A2 (300-student Browse & 45s Notifications Poll — 1,200 requests, `concurrency=50`):** Laptop baseline `p50 = 148.13 ms`, `p95 = 244.12 ms` (target: `p95 < 500 ms`, `0` errors).
- **Scenario B (100-student Simultaneous `"Join class"` Burst, `concurrency=100`):** Laptop baseline `p50 = 422.74 ms`, `p95 = 448.41 ms` (target: `p95 < 500 ms`, `0` errors, `joinRowCount = 100`).
- **Scenario C (100-student Simultaneous Test Answer Autosave, `concurrency=100`):** Laptop baseline `p50 = 277.50 ms`, `p95 = 309.04 ms` (target: `p95 < 500 ms`, `0` errors).
- **Scenario D (10 Simultaneous Manager Payment Entries, `concurrency=10`):** Laptop baseline `p50 = 99.14 ms`, `p95 = 162.40 ms` (target: `p95 < 500 ms`, `0` errors, `receiptCount = 10` sequential `CP/YYYY-YY/0001..0010`).

### 3. What to Do If `p95` Is Over `500 ms`
1. **First check CPU saturation on the login wave (Scenario A1):**
   - Run `htop` or `top` during the run. Password verification uses **Argon2id (`19 MiB` memory cost, `t=2` iterations)**, which is intentionally CPU- and memory-intensive to resist brute-force attacks. On a small 1–2 vCPU shared VPS, a simultaneous login burst can saturate 100% CPU and queue subsequent event-loop requests.
   - If CPU is pegged at 100% during Scenario A1 (or steals CPU from A2/B/C), move to a **2–4 dedicated-vCPU VPS plan** (not burstable/throttled shared vCPUs) or run 2 backend container replicas behind Caddy.
2. **Next check PostgreSQL disk I/O & connection pool:**
   - If Scenarios B, C, or D exceed `500 ms` while CPU is below 70%, check `iostat -xz 1` for disk write wait (`%iowait`) on the VPS volume during the 100-row simultaneous `INSERT`/`UPSERT` bursts, and ensure the server uses local NVMe SSD storage.
