# CoachingOS — Deployment & Background Worker Runbook

## 1. Build & Migrate
```bash
npm ci
npm run db:generate
npx prisma migrate deploy --schema prisma/schema.prisma
npm run build
```

## 2. Exact Start Commands

### Option A: Single-Process Deployment (API + Embedded BullMQ Workers)
By default, `backend/src/server.ts` starts the Express API server **and** registers/runs all three repeatable BullMQ workers (`assessment-auto-submit`, `subjective-photo-cleanup`, `fee-reminder-queue`) in the same Node process:
```bash
npm run start -w backend
```
*(Equivalent direct command: `node backend/dist/server.js`)*

### Option B: Separate API & Worker Processes
To run the HTTP API and the BullMQ background workers in separate processes/containers:
```bash
# 1. API process (disable embedded workers):
DISABLE_EMBEDDED_WORKERS=true npm run start -w backend

# 2. Dedicated BullMQ worker process:
npm run worker:prod -w backend
```
*(Equivalent direct command: `node backend/dist/worker.js`)*

## 3. Repeatable BullMQ Jobs & Restart Safety
All three jobs use `queue.upsertJobScheduler(schedulerId, { every }, { name, data })` in `backend/src/jobs.ts`:

| Queue | Deterministic Scheduler ID | Cadence | Idempotency Guarantee on Restart |
|---|---|---|---|
| `assessment-auto-submit` | `assessment-auto-submit-every-1m` | Every 60 s | Redis scheduler upserted in-place by ID; DB update is conditional on `status = 'IN_PROGRESS'`. |
| `subjective-photo-cleanup` | `subjective-photo-cleanup-daily` | Every 24 h | Redis scheduler upserted in-place by ID; queries only `deletedAt IS NULL` (60d after `resultsPublishedAt` or 120d after `endAt` if unpublished). |
| `fee-reminder-queue` | `fee-reminder-daily` | Every 24 h | Redis scheduler upserted in-place by ID; `FeeReminder` enforces `@@unique([instalmentId, triggerDateIst])` so restarts or re-runs create zero duplicate reminders. |

On `SIGTERM` / `SIGINT`, both `server.ts` and `worker.ts` close all BullMQ workers and queues before disconnecting Prisma and Redis.
