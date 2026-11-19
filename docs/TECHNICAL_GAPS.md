# CoachingOS — Technical Gaps

The PRD does not specify the items below, or specifies them in a way that does not fit the final stack. Product questions are in `DECISIONS_REQUIRED.md`. This file covers **engineering** gaps and how I plan to close them. Each proposed approach will be confirmed in the phase that needs it.

## 1. Data model gaps (PostgreSQL)
| Gap | PRD ref | Proposed approach | Phase |
|---|---|---|---|
| No session / refresh-token table | §8.1, §10 | `Session` with family ID, hashed token, rotation chain | 1 |
| No password-reset / activation token table | Mod A | `PasswordResetToken` (hashed, single-use, expiry) | 1 |
| Array references everywhere (`courseIds`, `teacherIds`, `batchIds`, `questionIds`, topic arrays) | §7 | Join tables with composite unique keys + FKs | 2+ |
| Embedded docs (`installments`, `correctionHistory`, `answers`, `options`) | §7.15, §7.11, §7.14, §7.13 | Child tables (options may be JSONB) | 5–6 |
| No Chapter model despite Course → Modules → Chapters | Mod C2 | `Chapter` table once D-18 is answered | 2 |
| No Topic model, but check-in/planner/questions use topic IDs | §7.13, §7.20–7.21 | `Topic` table (owner per D-18) | 2/5/7 |
| No `ClassJoin` (live join record) | Final Decisions | `ClassJoin(studentId, classId, firstJoinedAt, …)` unique pair | 4 |
| `liveRecordings` / `lectures.storageKey` assume stored video | §7.9, §7.23 | Replace with `RecordedLecture.youtubeVideoId` | 3–4 |
| No generic file metadata table | §8.5 `/files/:id/access` | `StoredFile(bucket, path, mime, size, sha256, uploadedBy, deletedAt, version)` | 3 |
| No Settings table | §5.3 | Typed `InstituteSetting` singleton row (contents per D-36) | 6/8 |
| No receipt number sequence | Mod I | Postgres `SEQUENCE` or counter row updated in the same transaction; unique constraint | 6 |
| `Int` overflow for paise totals | §7.15+ | `Int` per row is safe (max ≈ ₹2.14 crore); aggregates use `BigInt`/`SUM::bigint` | 6 |
| Active-enrolment uniqueness | §7.5 | Partial unique index `WHERE status='ACTIVE'` (raw SQL in migration) per D-09 | 2 |
| Audit append-only enforcement | §7.25 | DB trigger blocking UPDATE/DELETE + no repository methods | 1 |
| Check-in "date" in IST | §7.20 | Store `date` (`@db.Date`) computed in Asia/Kolkata, unique (studentId, date) | 7 |

## 2. API gaps
- **Pagination / sorting / filtering contract** not defined. Proposal: `?page=&pageSize=` (max 100) with `meta: { page, pageSize, total }`, plus a `sort` allowlist per endpoint.
- **Error code catalogue** not defined (only `VALIDATION_ERROR`). Proposal: `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INVALID_CREDENTIALS`, `IDEMPOTENCY_REPLAY`, `INTERNAL`.
- **Idempotency** for payments/jobs mentioned but no mechanism. Proposal: `Idempotency-Key` header on `POST /admin/fee-accounts/:id/payments`, stored with a unique constraint and the response replayed.
- Missing endpoints: session list/revoke; admin user status; admin attendance view/export (only the teacher export exists); settings CRUD; Ranker membership; topics listing for check-in; receipts download; student feedback list exists but admin "deactivate expired" is via PATCH; class join (YouTube); recorded-lecture CRUD; notifications preferences.
- `/uploads/presign` + `/uploads/complete` are S3-style. They get replaced by Supabase flows per D-21.
- `/teacher/classes/:id/livekit-token`, `/student/classes/:id/livekit-token` and `/webhooks/livekit` are **removed**.

## 3. YouTube integration details (Phase 4)
- Accepted inputs: `https://www.youtube.com/watch?v=ID`, `https://youtube.com/live/ID`, `https://youtu.be/ID`, `https://www.youtube.com/embed/ID`, plus the `m.` subdomain. Only `https`. Host allowlist checked on the **parsed URL host**, never by substring match. ID regex `^[A-Za-z0-9_-]{11}$`. Store the ID only.
- Embed: `https://www.youtube-nocookie.com/embed/{id}?rel=0&modestbranding=1`. `rel=0` limits suggestions to the same channel. YouTube may still show ads/suggestions, which is a documented limit.
- CSP: `frame-src https://www.youtube-nocookie.com`. The iframe gets `referrerpolicy="strict-origin-when-cross-origin"` and `allow` limited to what playback needs.
- Unlisted live streams embed only if **embedding is allowed** on the stream. Live streaming must be **enabled on the channel** (first activation can take up to 24 h). Both are client operational prerequisites (D-17).
- The platform cannot read live status or the replay duration without the YouTube Data API (not in scope). Status is set manually by the teacher.
- If the teacher ends and restarts a stream, the video ID changes. The teacher must update the link (PATCH endpoint, audited).

## 4. Supabase Storage details (Phase 3)
- Buckets created **private**. The backend uses `SUPABASE_SERVICE_ROLE_KEY` only. No Supabase client or anon key is needed in the frontend at all.
- Download: backend permission check → `createSignedUrl(path, ttl)` (TTL per D-23) → short-lived URL returned. It is never cached in a shared cache.
- Upload: Multer (memory, size-capped) → magic-byte check (e.g. `file-type`) + extension allowlist → path `materials/{courseId}/{uuid}.{ext}` (no user-supplied names in paths) → upload → DB row written only after storage confirms. On DB failure, delete the orphan object (compensation).
- Supabase **free-tier projects pause after inactivity**. Production needs a paid plan or a keep-alive, which is a client cost (D-20).
- An automated check confirms the bucket is not public (a request to the public URL must fail).

## 5. Background jobs (Phase 6)
- BullMQ requires Redis `maxmemory-policy noeviction`. Some managed Redis free tiers do not allow it (D-20).
- Repeatable job runs on a schedule. Each reminder job ID = `reminder:{installmentId}:{offsetDays}:{channel}` for idempotency. The balance is re-checked inside the job before sending.
- Separate worker process; health check via a heartbeat key.

## 6. Auth implementation details (Phase 1)
- Argon2id (`argon2` npm, memory ≥ 19 MiB, t=2, p=1, the OWASP minimum) as the PRD allows. A native build on Windows works with Node 22 prebuilt binaries. Fallback is bcrypt cost 12 if the build fails (will report).
- Access JWT is HS256 with a ≥ 256-bit secret, short TTL, and claims kept minimal. **Plan:** the backend loads the user (a cheap PK lookup) on every authenticated request and uses the DB role and status, not just the token claims, so a deactivation takes effect immediately rather than when the token expires.
- Refresh token is opaque (not a JWT); only the SHA-256 hash is stored.
- Prisma + a pooled connection (Supabase/Neon pooler) needs `DATABASE_URL` (pooled, `pgbouncer=true`) + `DIRECT_URL` for migrations.

## 7. Testing and CI gaps
- PRD names k6 but no unit/integration framework. Proposal: **Vitest** (both workspaces), **Supertest** (API), **Testing Library** (React), **Playwright** (E2E), using a real Postgres test DB reset per test file (truncate) via Docker.
- No CI defined. Proposal: GitHub Actions running lint/typecheck/test/build with Postgres + Redis service containers, once a remote repository exists (none yet).
- Permission-matrix test (§9) should be **data-driven**: one table of (role, endpoint, expected status).

## 8. Operations gaps (Phase 8)
- Backups: depends on the Postgres host (D-20). Restore must actually be tested.
- Error monitoring: PRD says "error tracking" with no tool named (e.g. Sentry free tier). Needs approval because it sends data to a third party.
- Log retention and IP storage policy (privacy, D-37).
- Time sync: all servers in UTC. IST conversion happens only in code (`date-fns-tz`/`Intl`).
