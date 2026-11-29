# CoachingOS — Local Setup, First-Admin Bootstrap & Admin Recovery

## 1. Prerequisites
- **Node.js** 22+ and **npm** 10+
- **PostgreSQL** 16+ (default local port `5433`, databases `coachingos_dev`, `coachingos_test`, `coachingos_e2e`)
- **Redis** 7+ (default local port `6380`)

`docker-compose.yml` provides both services on ports `5433` and `6380`, and `docker/postgres-init/01-create-databases.sql` creates `coachingos_test` and `coachingos_e2e` automatically.

## 2. Environment variables
Copy `.env.example` to `.env` in the repository root. Never commit `.env`.

Required variables validated at startup by `backend/src/config/env.ts` (Zod):
- `DATABASE_URL` — PostgreSQL connection string
- `REDIS_URL` — Redis connection string
- `JWT_ACCESS_SECRET` — at least 32 characters (HS256 access-token signing key)
- `ACCESS_TOKEN_TTL_SECONDS` — access token lifetime in seconds (default `900` = 15 minutes)
- `SESSION_TTL_DAYS` — absolute session lifetime in days from login (default `7`, D-44)
- `CLIENT_ORIGIN` — comma-separated browser origin allowlist (e.g. `http://localhost:5173`)
- `COOKIE_SECURE` — `true` required when `NODE_ENV=production`
- `LOGIN_IP_MAX_FAILURES` — generous per-IP failed-login threshold (default `300` per `LOGIN_IP_WINDOW_SECONDS=900`, D-46; no account lockout)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET_MATERIALS` — private Supabase Storage configuration (example: `SUPABASE_BUCKET_MATERIALS=materials`; the bucket name is only whatever the `SUPABASE_BUCKET_MATERIALS` env variable holds)
- `APP_TIMEZONE` — `Asia/Kolkata`
- `DEMO_YOUTUBE_ID` (optional) — 11-character YouTube video ID used by the staging/development demo seed (`npm run seed:demo`); defaults to the placeholder `DEMO_VIDEO1` when not set.

There are **no email provider variables** in Version 1 (D-02).

## 3. Database migrations
All schema changes live in `prisma/migrations/` and are committed to version control:
- `20261118000000_phase1_init` — `User`, `Session`, `RefreshToken`, `AuditLog` tables, indexes, foreign keys and the `audit_log_immutable` trigger.
- `20261118000001_remove_account_lockout` — removes `failedLoginCount` and `lockedUntil` from `User` per D-46.

Apply migrations to the configured database:
```bash
npm run db:migrate
```

## 4. One-time first-admin bootstrap (D-03)
There is **no public signup endpoint**. Before handing the system to the client, the developer creates the first `ADMIN` account on the server:

```bash
npm run admin:bootstrap -- --login ADMIN-01 --name "Chemistry Point Admin" --password "<InitialTemporaryPassword>"
```
Or run `npm run admin:bootstrap` interactively without flags.

Behaviour:
1. Checks inside a database transaction whether any `ADMIN` row exists. If one already exists, the script **refuses to run** and exits with code `1`.
2. Validates the login ID (`3–32` characters, `A–Z a–z 0–9 . _ -`) and password rules (at least 8 characters, not on the common-password blocklist, not equal to the login ID; D-43).
3. Hashes the password with Argon2id (`19 MiB`, `t=2`, `p=1`) and sets `mustChangePassword = true`.
4. Appends an `ADMIN_BOOTSTRAPPED` row (`actorType = SYSTEM_CLI`) to `AuditLog`.
5. Never prints or logs the password.
6. When the client signs in for the first time, the platform forces them to set their own personal password before any other page or API can be used.

## 5. Main-admin password recovery (D-02)
If an administrator forgets their password and no other active administrator is available to reset it in the Admin portal, the developer runs the server-side recovery command:

```bash
npm run admin:recover -- --login ADMIN-01 --password "<NewTemporaryPassword>"
```
Optional flag: `--reactivate` (if the admin account was also `INACTIVE`, restores it to `ACTIVE`).

Behaviour:
1. Refuses to run on `STUDENT` or `TEACHER` accounts (those are reset by Admin inside the Admin portal).
2. Validates and hashes the new temporary password with Argon2id.
3. Sets `mustChangePassword = true`.
4. Immediately revokes all active sessions of that admin (`revokedReason = ADMIN_RECOVERY`).
5. Appends an `ADMIN_RECOVERY_CLI` row to `AuditLog`.

## 6. Starting the API Server, Frontend & Repeatable BullMQ Background Jobs
CoachingOS runs five repeatable BullMQ background jobs backed by Redis:
1. **`assessment-auto-submit`** (scheduler ID `assessment-auto-submit-every-1m`, runs every 60s) — auto-submits expired `IN_PROGRESS` test/subjective attempts.
2. **`subjective-photo-cleanup`** (scheduler ID `subjective-photo-cleanup-daily`, runs every 24h) — deletes answer photos from private Supabase Storage 60 days after `resultsPublishedAt` (or 120 days after test `endAt` if results are never published).
3. **`fee-reminder-queue`** (scheduler ID `fee-reminder-daily`, runs every 24h) — generates idempotent in-app fee reminders and fee notifications 5 days before an unpaid instalment's due date, on the due date, and every 7 days while overdue.
4. **`student-notification-sweep`** (scheduler ID `student-notification-sweep-every-5m`, runs every 5m) — generates idempotent in-app notifications for published `LIVE` classes and `TEST`/`SUBJECTIVE` tests starting within the next 24 hours (plus `LIVE` classes currently live and open `QUIZ` assessments).
5. **`student-notification-cleanup`** (scheduler ID `student-notification-cleanup-daily`, runs every 24h) — deletes in-app notifications older than 90 days.

### Exact start commands
- **Start API server + embedded BullMQ workers (default single-process mode):**
  ```bash
  npm run dev -w backend
  # Production build:
  npm run build && npm run start -w backend
  ```
- **Start API server and standalone BullMQ worker as separate processes (optional two-process mode):**
  ```bash
  # Process 1 — API server without embedded workers:
  DISABLE_EMBEDDED_WORKERS=true npm run start -w backend

  # Process 2 — Standalone BullMQ worker:
  npm run worker -w backend
  ```
- **Start frontend dev server:**
  ```bash
  npm run dev -w frontend
  ```

### Effect of a server or worker restart
- Each repeatable schedule is registered via `queue.upsertJobScheduler(schedulerId, ...)` using a fixed deterministic `schedulerId`. On restart, BullMQ overwrites that single Redis scheduler key in place — **no duplicate repeatable schedules or duplicate jobs are created**.
- Every job handler is also idempotent in PostgreSQL (`status = 'IN_PROGRESS'` conditional update for auto-submit; `deletedAt IS NULL` filter for photo cleanup; unique `(instalmentId, triggerDateIst)` constraint on `FeeReminder` for fee reminders), so a restart or retry **never creates duplicate reminders or double-grades attempts**.
