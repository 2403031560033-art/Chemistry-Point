# CoachingOS — Implementation Plan

**Source of truth:** PRD v1.0, with `CoachingOS_Final_Decisions_and_System_Flow.md` overriding the database (PostgreSQL + Prisma), live classes (YouTube Live) and storage (Supabase private buckets). Standing rules are the **GLOBAL RULES** in `CoachingOS_Antigravity_Phase_Wise_Prompts_v2.md`.
**Starting point:** no code (see `CURRENT_STATE_AUDIT.md`). Everything is new. Nothing has to be migrated.

---

## 1. Architecture (target)

```mermaid
flowchart LR
  subgraph Browser
    FE["frontend: React + Vite SPA (Admin / Teacher / Student shells)"]
    YT["YouTube nocookie iframe"]
  end
  FE -->|"HTTPS JSON /api/v1, access token in memory, refresh in HttpOnly cookie"| API
  API["backend: Express + TS modular monolith"] --> PG[("PostgreSQL via Prisma")]
  API --> SB[("Supabase Storage, private buckets, signed URLs")]
  API --> R[("Redis")]
  W["backend worker: BullMQ (fee reminders)"] --> R
  W --> PG
  FE -.->|"embed by stored video ID"| YT
```

- **Modular monolith.** Each backend module has `routes → controller → service → repository (Prisma)` plus `schemas` (Zod) and `policy`. Route handlers contain no business logic.
- **One worker process** from the same codebase (`backend/src/worker.ts`), added in Phase 6.
- **Time:** stored as UTC `timestamptz`, displayed in `Asia/Kolkata`. Date-only fields such as the check-in date and due dates are calculated in IST.
- **Money:** integer paise. Ledger writes run in a single Postgres transaction with an idempotency key.

## 2. Proposed folder structure (NOT created yet)

```text
cp final/                         ← repo root (git init in Phase 1)
├── package.json                  ← npm workspaces: ["frontend", "backend"]; root scripts lint/typecheck/test/build
├── docker-compose.yml            ← local PostgreSQL 16 + Redis 7 (dev & test DBs)
├── .env.example                  ← placeholders only, no secrets
├── .gitignore  .editorconfig  .nvmrc (22)
├── README.md
│
├── prisma/
│   ├── schema.prisma             ← single schema, generator output consumed by backend
│   ├── migrations/               ← committed
│   └── seed.ts                   ← dev-only seed (no fake prod data); NOT the admin bootstrap
│
├── backend/
│   ├── package.json  tsconfig.json  vitest.config.ts  .eslintrc
│   ├── src/
│   │   ├── app.ts                ← express app factory (testable, no listen)
│   │   ├── server.ts             ← http listen
│   │   ├── worker.ts             ← BullMQ worker entry (Phase 6)
│   │   ├── config/env.ts         ← Zod-validated env, fail fast
│   │   ├── lib/                  ← prisma client, logger (pino + redaction), errors, http envelope, crypto, time (IST)
│   │   ├── middleware/           ← requestId, auth, requireRole, rateLimit, validate, errorHandler, notFound, csrf
│   │   ├── policy/               ← central RBAC + ownership rules (one place)
│   │   ├── modules/
│   │   │   ├── auth/             ← Phase 1
│   │   │   ├── users/            ← Phase 1 (accounts, status)
│   │   │   ├── audit/            ← Phase 1
│   │   │   ├── health/           ← Phase 1
│   │   │   ├── students/ teachers/ courses/ batches/ enrolments/       ← Phase 2
│   │   │   ├── classes/ materials/ files/ recorded-lectures/          ← Phase 3
│   │   │   ├── live/             ← Phase 4 (YouTube ID, join records)
│   │   │   ├── attendance/ assessments/ results/                      ← Phase 5
│   │   │   ├── fees/ reminders/ receipts/                             ← Phase 6
│   │   │   ├── checkins/ planner/ ranker/ feedback/                   ← Phase 7
│   │   │   └── notifications/ reports/ settings/                      ← Phases 6–8
│   │   ├── jobs/                 ← queue definitions (Phase 6)
│   │   └── scripts/              ← admin-bootstrap.ts (D-03), admin-recover.ts (D-02); server-only CLI
│   └── test/                     ← integration tests (Supertest + real test Postgres), factories, helpers
│
├── frontend/
│   ├── package.json  tsconfig.json  vite.config.ts  tailwind.config.ts  vitest.config.ts
│   ├── index.html
│   └── src/
│       ├── main.tsx  app/ (router, providers, query client)
│       ├── lib/api/              ← typed API client, single-flight token refresh, error mapping
│       ├── lib/auth/             ← auth context, route guards (UX only)
│       ├── design/               ← tokens (colours from Global Rules), base components
│       ├── layouts/              ← AdminShell (desktop sidebar), TeacherShell, StudentShell (mobile bottom nav)
│       ├── features/             ← auth, admin, teacher, student, … (per phase)
│       ├── pages/errors/         ← Unauthorized (403), SessionExpired, NotFound
│       └── test/
│
└── docs/
    ├── CURRENT_STATE_AUDIT.md  IMPLEMENTATION_PLAN.md  TECHNICAL_GAPS.md
    ├── SECURITY_AUDIT.md  DECISIONS_REQUIRED.md  PHASE_STATUS.md
    └── (added as built) ARCHITECTURE.md  DATABASE.md  API.md  RBAC.md  SETUP.md
        DEPLOYMENT.md  TESTING.md  KNOWN_LIMITS.md
```

Notes:
- This uses your requested `frontend/ backend/ prisma/ docs/` layout instead of PRD §13's `client/ server/ shared/`. Shared Zod schemas live in `backend/src/modules/*/schemas` and are mirrored on the frontend. If duplication grows, a small `shared/` workspace can be added later. **Shared types are not needed for Phase 1.**
- `prisma/` sits at the root as requested. The backend references it via `"prisma": { "schema": "../prisma/schema.prisma" }`.

## 3. Phase map (from the Phase-wise Prompts v2)

| Phase | Goal | Depends on decisions |
|---|---|---|
| 0 | Audit and plan (this document set) | none |
| 1 | Foundation, login, roles, permissions | DECIDED: D-01, D-02, D-03, D-04, D-06, D-10, D-29, D-39. **Open: D-43, D-44, D-45, D-46, D-47, D-48, D-49, D-50 (scope), D-51** |
| 2 | Students, teachers, courses, batches, enrolments, batch-scoped permission tests (moved from Phase 1, D-06), permanent student deletion (D-10, D-50) | D-07, D-08, D-09, D-11, D-18, D-19, D-30, D-33 (model), D-37, D-40 |
| 3 | Schedule, notes, study material (Supabase), recorded-lecture table | D-12, D-13, D-17, D-21, D-22, D-23, D-24, D-38, D-41 |
| 4 | YouTube Live, join records, recordings | D-14, D-15, D-17 |
| 5 | Attendance, tests, quizzes, results | D-16, D-18 (topics), D-28 |
| 6 | Fees, manual payments, receipts, reminders | D-22, D-25, D-26, D-31, D-36 |
| 7 | Check-in, planner, Ranker, feedback | D-18, D-32, D-33, D-34 |
| 8 | Notifications, reports, security, testing, deployment | D-05, D-20, D-25, D-27, D-35, D-36, D-37 |

---

## 4. PHASE 1: exact scope (revised 2026-11-18 per product-owner decisions; awaiting approval)

Changes from the original Phase 1 prompt, per D-01, D-02, D-03, D-04, D-06, D-10, D-39:
- **Removed:** email-based password reset, activation links, the `PasswordResetToken` table, reset-token tests, the email provider, and the "teacher on an unassigned batch" test (moved to Phase 2).
- **Added:** login by ID, Admin-set password reset, forced password change at first login, one session per Student/Teacher (a new login replaces the old one), 7-day session expiry, the main-admin recovery command, audit logging for resets, and the ACTIVE / INACTIVE / ARCHIVED statuses with a last-active-admin guard.

Items marked **[D-xx]** depend on an open question in `DECISIONS_REQUIRED.md` §A. The value in brackets is the default I would use **only if you approve it**.

### 4.1 In scope

**Repository and tooling**
1. `git init`, `.gitignore` (node_modules, dist, `.env*` except `.env.example`, coverage).
2. Root npm workspaces with scripts `lint`, `typecheck`, `test`, `build`, `db:migrate`, `db:reset:test`, `admin:bootstrap`, `admin:recover`.
3. `docker-compose.yml` with PostgreSQL 16 (`coachingos_dev`, `coachingos_test`) and Redis 7 (Phase 1 uses it only for the login rate-limit store).
4. ESLint + Prettier + strict TypeScript in both workspaces. A lint rule bans `$queryRawUnsafe`.

**Backend foundation**
5. `config/env.ts`: Zod-validated env; the process exits with a clear message if anything is missing. Vars: `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET` (≥ 32 bytes), `ACCESS_TOKEN_TTL` (15m), `SESSION_TTL_DAYS` (7), `CLIENT_ORIGIN`, `COOKIE_DOMAIN`, `APP_TIMEZONE=Asia/Kolkata`. **No email variables.**
6. Structured logging (pino) with request IDs and **redaction** of `password`, `currentPassword`, `newPassword`, `token`, `authorization`, `cookie`, `set-cookie`.
7. Security middleware: helmet, CORS allowlist (`CLIENT_ORIGIN`, credentials), JSON body limit, `trust proxy`.
8. Central error handler with the PRD §8 envelope. 404 handler. No stack traces in production.
9. `GET /api/v1/health` and `GET /api/v1/ready` (DB + Redis).

**Database (first Prisma migration). No batch or enrolment tables (D-06).**
10. `User`:
    - `id` (uuid)
    - `role` (`ADMIN | TEACHER | STUDENT`)
    - `status` (`ACTIVE | INACTIVE | ARCHIVED`, per D-10)
    - `loginId`: the Student ID, Teacher ID or admin username (D-01). Unique and case-insensitive (stored lower-cased plus a unique index); format rules per **[D-47: unique across all roles, `A–Z a–z 0–9 . _ -`, 3–32 chars, typed by Admin]**
    - `name`
    - `email?`, `phone?`: optional, **not used for login**, not unique
    - `passwordHash` (argon2id)
    - `mustChangePassword` (default `true`)
    - `passwordChangedAt`
    - `lastLoginAt`
    - `archivedAt`
    - `createdById`
    - timestamps
11. `Session`:
    - `id`, `userId`, `familyId`
    - `refreshTokenHash` (unique)
    - `expiresAt`, set to 7 days **[D-44: absolute from login]**
    - `lastUsedAt`
    - `revokedAt`
    - `revokedReason`: `LOGOUT | REPLACED_BY_NEW_LOGIN | PASSWORD_RESET_BY_ADMIN | PASSWORD_CHANGED | STATUS_CHANGED | REUSE_DETECTED | ADMIN_RECOVERY | EXPIRED`
    - `replacedBySessionId`, `userAgent`, `ip`
    - index on (`userId`, `revokedAt`)
12. `AuditLog`:
    - `actorId?`; `actorType` (`USER | SYSTEM_CLI | ANONYMOUS`)
    - `actorLoginIdSnapshot`, so audit rows remain valid even if a user is later permanently deleted (D-50)
    - `action`, `entityType`, `entityId`
    - `before` / `after` (JSONB, **never containing password hashes**)
    - `reason`, `ip`, `userAgent`, `createdAt`
    - **Append-only:** a DB trigger rejects UPDATE/DELETE.

**Authentication** (`/api/v1/auth/*`)
13. `POST /auth/login` `{ loginId, password }`:
    - Verifies with argon2id.
    - Rejects INACTIVE and ARCHIVED users with the **same generic** `INVALID_CREDENTIALS` used for wrong passwords and unknown IDs. Unknown IDs still run a dummy hash so response timing is equal.
    - **Pending fees are never checked here** (D-10).
    - On success it issues a JWT access token (15 min; claims `sub`, `role`, `sid`) and sets an opaque refresh token in an `HttpOnly; Secure; SameSite` cookie scoped to `/api/v1/auth`. Only the token's hash is stored.
    - **STUDENT / TEACHER:** in one DB transaction, all other active sessions are revoked (`REPLACED_BY_NEW_LOGIN`) before the new one is created (D-04). **ADMIN:** no session limit.
    - The response includes `mustChangePassword`.
14. **Per-request session check:** every authenticated request loads the user and the `sid` session in one query. The request is rejected if the session is revoked or expired, or the user is not ACTIVE. This means a replaced or reset session is cut off **immediately**, not when its 15-minute access token expires. Error codes: `SESSION_REPLACED` (shown on the old device **[D-51]**), `SESSION_EXPIRED`, `UNAUTHENTICATED`.
15. **Forced password change:** while `mustChangePassword = true`, every endpoint except `POST /auth/change-password`, `POST /auth/logout` and `GET /auth/me` returns `403 PASSWORD_CHANGE_REQUIRED`. This is enforced on the backend, not only in the UI.
16. `POST /auth/refresh`: rotation within the same family, with the 7-day expiry **[D-44]**. **Reuse detection:** presenting an already-rotated token revokes the family and writes an audit row.
17. `POST /auth/logout` (current session). `GET /auth/me`. `GET /auth/sessions` and `DELETE /auth/sessions/:id` (own sessions only; mainly useful for admins, who may have several).
18. `POST /auth/change-password` `{ currentPassword, newPassword }`: checks the current password, applies the password rules **[D-43]**, clears `mustChangePassword`, and revokes all **other** sessions.
19. Login protection: Redis rate limit per IP on failed login attempts (D-46: no account lockout; generous per-IP limit for shared WiFi/mobile NAT); `429` with a generic message.
20. CSRF on the cookie endpoints (`/auth/refresh`, `/auth/logout`): `Origin` allowlist + a required custom header. It becomes a double-submit token if D-05 ends up cross-site.
21. **Removed:** `/auth/forgot-password`, `/auth/reset-password`, activation links (D-02).

**Accounts (Admin)** (`/api/v1/admin/users*`, ADMIN only)
22. `POST /admin/users` `{ role, loginId, name, initialPassword, email?, phone? }`:
    - Admin may create a TEACHER, STUDENT or **ADMIN** (D-39).
    - The password is hashed immediately and `mustChangePassword = true`.
    - The strict Zod schema rejects unknown fields.
    - Writes audit `USER_CREATED` (no password).
23. `GET /admin/users`: paginated and filterable by role and status. **ARCHIVED users are hidden by default** (`?status=ARCHIVED` shows them). `GET /admin/users/:id` returns user details. **No endpoint ever returns `passwordHash` or any password.**
24. `PATCH /admin/users/:id`: name, email, phone, plus loginId **[D-47]**. Role and status cannot be changed here.
25. `POST /admin/users/:id/reset-password` `{ newPassword }` (D-02):
    - Admin sets a new password for a STUDENT or TEACHER, and for another ADMIN **[D-48]**.
    - Sets `mustChangePassword = true` **[D-45]**.
    - **Revokes all of that user's sessions** (`PASSWORD_RESET_BY_ADMIN`).
    - Writes audit `ADMIN_PASSWORD_RESET` (actor, target, time; never the password).
    - An admin cannot use this on themselves; they use change-password instead.
26. `PATCH /admin/users/:id/status` `{ status, reason }` with values ACTIVE / INACTIVE / ARCHIVED:
    - Moving to INACTIVE or ARCHIVED revokes all of the user's sessions.
    - ARCHIVED sets `archivedAt`, and the user disappears from default lists.
    - Restoring from ARCHIVED follows **[D-49: allowed, ID stays reserved]**.
    - **Guard:** the request is refused if it would leave **zero active admins** (D-39). The check uses a row lock in a transaction, so two simultaneous requests cannot both pass.
    - Admin-on-admin status changes follow **[D-48]**.
    - Writes audit `USER_STATUS_CHANGED`.
27. **No permanent delete endpoint in Phase 1.** "Delete" means ARCHIVE (D-10). Permanent deletion, allowed only when no payment, attendance or result records exist, is built in Phase 2 **[D-50]**. A permanent delete of the **last active admin** will also be blocked.
28. **No signup endpoint of any kind.** Role cannot be changed through any endpoint (escalation is blocked by design). The per-IP failed-login limit is generous (default 300 attempts per 15 min per IP, configurable via env); there is no per-account lockout (D-46).

**Server commands** (run by the developer on the server; not exposed over HTTP)
29. `npm run admin:bootstrap` (D-03): prompts for username, name and password (hidden input, entered twice, password rules applied). It **refuses if any ADMIN already exists**, creates the admin with `mustChangePassword = true`, writes audit `ADMIN_BOOTSTRAPPED` (actor `SYSTEM_CLI`), and never prints the password.
30. `npm run admin:recover -- --login <username>` (D-02):
    - Works only on ADMIN accounts.
    - Prompts for a new temporary password (hidden, entered twice), sets `mustChangePassword = true`, and **revokes all of that admin's sessions**.
    - If the target is the only admin and it is INACTIVE, it can be reactivated with an explicit `--reactivate` flag.
    - Writes audit `ADMIN_RECOVERY_CLI`.
    - Documented in `docs/SETUP.md` (handover section).

**Permissions**
31. `backend/src/policy/`: one central policy module covering `requireAuth`, `requireRole`, `requirePasswordChanged`, and own-record helpers (users can see and revoke only their own sessions and profile). Batch- and course-scoped helpers come in Phase 2 (D-06).
32. **Deny by default:** routers are mounted behind `requireAuth` unless explicitly public (`login`, `refresh`, `health`, `ready`). A route-registry test fails if any route is neither public-listed nor role-guarded.

**Frontend**
33. Vite + React + TS + Tailwind with the **Global Rules palette** (D-29).
34. Typed API client: access token kept in memory only, single-flight refresh on 401, and handling of `PASSWORD_CHANGE_REQUIRED`, `SESSION_REPLACED`, `SESSION_EXPIRED`.
35. Pages:
    - **Sign in** (an "ID" field, not email)
    - **Change password**: forced after first login or after an admin reset, and also available from the profile menu
    - **Session expired**
    - **Signed in elsewhere** **[D-51]**
    - **Unauthorized (403)**
    - **Not found**
    - **No "Forgot password" link.** Instead the sign-in page shows the text "Forgot your password? Contact the institute office."
36. Role shells following the mockup layouts (Admin/Teacher with a desktop sidebar, Student with mobile bottom nav). **Only working pages appear in navigation:**
    - **Home:** honest empty state
    - **Admin → Users:**
      - create a student, teacher or admin
      - list, search and filter, with archived users hidden by default
      - edit basic details
      - reset password
      - activate, deactivate, archive
      - confirmation dialogs for reset, deactivate and archive
      - the last-admin guard error is shown clearly
    - **All roles:** **Change password**; Admin also gets **My sessions**
37. Protected routes and role-based redirect after login (UX only; the backend enforces). Accessible forms built with React Hook Form + Zod.

**Audit events written in Phase 1**
`AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `AUTH_LOGOUT`, `AUTH_SESSION_REPLACED`, `AUTH_REFRESH_REUSE_DETECTED`, `AUTH_PASSWORD_CHANGED`, `ADMIN_PASSWORD_RESET`, `SESSION_REVOKED`, `ADMIN_BOOTSTRAPPED`, `ADMIN_RECOVERY_CLI`, `USER_CREATED`, `USER_UPDATED`, `USER_STATUS_CHANGED`, `PERMISSION_DENIED` (sampled).

**Docs updated at the end of Phase 1**
`README.md`, `docs/SETUP.md` (local run, bootstrap, **admin recovery**), `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/API.md`, `docs/RBAC.md`, `docs/TESTING.md`, `docs/PHASE_STATUS.md`, `docs/SECURITY_AUDIT.md`.

### 4.2 Out of scope for Phase 1
- Batch, enrolment and course tables, and batch-scoped permission tests (Phase 2, D-06)
- Student/teacher **profiles** (guardian, joining date, subjects)
- Permanent deletion (Phase 2, D-50)
- Fee warning banner (Phase 6, D-10/D-25)
- Supabase, YouTube, BullMQ
- **Any email/SMS**
- KPI dashboards and deployment

### 4.3 Tests (against a real test Postgres)
Backend (Vitest + Supertest):
1. Good login by **ID** for each role → 200, access token, refresh cookie flags. Login ID is case-insensitive **[D-47]**.
2. Login with email or phone in the ID field → generic 401 (they are not identifiers).
3. Bad password, unknown ID, INACTIVE user and ARCHIVED user → identical generic 401.
4. Expired access token → 401; tampered token → 401.
5. Refresh rotation: the new token works and the old one is rejected. **Reuse** → the family is revoked and an audit row is written.
6. Refresh after 7 days → `SESSION_EXPIRED` (clock mocked) **[D-44]**.
7. **One session:** Student logs in on device A, then B → A's access token *and* refresh are rejected immediately (`SESSION_REPLACED`). The same holds for Teacher.
8. **Admin unlimited:** Admin logs in on A and B → both sessions stay valid.
9. **Forced change:** a new user with `mustChangePassword` calling any other endpoint → 403 `PASSWORD_CHANGE_REQUIRED`. After a change, access works and other sessions are revoked.
10. Password rules are enforced on create, reset, change and both CLI commands **[D-43]**.
11. **Admin reset:** the target's sessions are revoked, `mustChangePassword = true` **[D-45]**, the old password fails, the new one works, and the audit row exists **without** any password or hash.
12. Teacher or Student calling the reset endpoint → 403. Admin resetting their own password via the admin endpoint → 400. Admin-on-admin reset behaves per **[D-48]**.
13. No API response contains `passwordHash` (scan of all user endpoint responses).
14. Status: INACTIVE or ARCHIVED → existing sessions revoked and login blocked. Archived users are hidden from the default list. Restore behaves per **[D-49]**.
15. **Last-admin guard:** deactivating or archiving the only active admin → 409. Two simultaneous requests to deactivate the last two admins → at least one still active.
16. Admin creates another Admin → the new admin has full access (D-39).
17. **Bootstrap:** creates the first admin; a second run refuses.
18. **Recovery:** resets the admin password, revokes sessions, forces a change, writes the audit row; refuses non-admin targets.
19. Per-IP rate limit on repeated failed logins (D-46: no account lockout).
20. **No public signup:** `/auth/register`, `/auth/signup`, `/auth/forgot-password` → 404. `/admin/users` without a token → 401. The route-registry test passes.
21. **Role escalation:** extra `role`/`status` fields in `PATCH /admin/users/:id` or self endpoints → 400 (strict schema). No endpoint changes role.
22. Student → admin API → 403. Teacher → admin API → 403.
23. **Own-record:** a user cannot list or revoke another user's sessions (404). A Student/Teacher cannot read `/admin/users/:id` for anyone, including themselves (403); they get their own data from `/auth/me` only.
24. Log redaction: login, change and reset requests never log passwords or tokens.
25. Env validation: a missing `JWT_ACCESS_SECRET` → startup refused.
26. Audit table: UPDATE/DELETE rejected by the trigger.

Frontend (Vitest + Testing Library):
27. Route guards: unauthenticated → sign-in; wrong role → 403; `mustChangePassword` → change-password page.
28. Sign-in form uses an ID field, shows a generic error, and has no forgot-password link.
29. API client: single-flight refresh; `SESSION_REPLACED` → "Signed in elsewhere" page; refresh failure → Session expired.

E2E (Playwright, local):
30. Bootstrap admin → first login forces a password change → admin creates a teacher and a student → each logs in, is forced to change their password, and lands on their own shell → student cannot open an admin URL → admin resets the student's password → the student's open session is logged out.

### 4.4 Phase 1 acceptance criteria (exit)
| # | Criterion | Evidence |
|---|---|---|
| AC1 | `npm run lint`, `typecheck`, `test`, `build` pass from the root | Exact commands + output |
| AC2 | `docker compose up` + `npm run db:migrate` builds the schema from committed migrations on an empty DB | Output |
| AC3 | First admin is created only via `admin:bootstrap`; a second run is refused; `admin:recover` works and is documented | Tests 17–18, `docs/SETUP.md` |
| AC4 | Admin, teacher and student log in **by ID**; email/phone are not accepted as login | Tests 1–2, E2E 30 |
| AC5 | First login and admin reset force a password change, enforced on the backend | Tests 9, 11, 27 |
| AC6 | Admin password reset revokes the user's sessions, is audit-logged, and no password or hash is ever returned or logged | Tests 11, 13, 24 |
| AC7 | Student/Teacher have one active session (a new login replaces the old one immediately); Admin is unlimited; sessions expire after 7 days | Tests 6–8 |
| AC8 | INACTIVE/ARCHIVED block login and revoke sessions; archived users are hidden by default; the last active admin cannot be deactivated or archived | Tests 14–15 |
| AC9 | No signup, forgot-password or email paths exist; role escalation is impossible | Tests 20–21 |
| AC10 | Every non-public endpoint requires auth + role; role-level and own-record denials are tested | Tests 22–23, route-registry test |
| AC11 | Per-IP rate limiting active on failed logins | Test 19 |
| AC12 | No secrets in the repo or frontend bundle; `.env.example` has placeholders only | `grep` of `frontend/dist`, diff review |
| AC13 | Audit rows exist for every Phase 1 security event; the audit table is append-only | Tests 11, 18, 26 |
| AC14 | UI uses the Global Rules palette; forms are keyboard accessible; loading/error/empty states on every Phase 1 page | Component tests + checklist |
| AC15 | `docs/PHASE_STATUS.md` and the technical docs are updated; open decisions listed | Files |

### 4.5 Credentials needed for Phase 1
**None.** Local Docker Postgres and Redis; no email provider (D-02).

---

## 5. Later phases (summary; full scope is defined at the start of each phase)
- **Phase 2:** batch-scoped permission tests moved from Phase 1 (D-06), permanent student deletion when no records exist (D-10/D-50), Student/Teacher profiles (`/admin/students`, `/admin/teachers`), Course (+ modules/chapters per D-18), Batch, `BatchCourse`, `BatchTeacher`, `Enrolment` history (partial unique index for the active enrolment per D-09), search/filter/paginate, archive, audit.
- **Phase 3:** `Class` (UTC times, IST display, conflict detection via overlap queries per teacher/batch, admin override per D-38), `StoredFile` + `StudyMaterial` with Supabase private buckets, backend-only service key, magic-byte validation, signed URLs, `RecordedLecture` table (YouTube ID, no player yet).
- **Phase 4:** YouTube URL parser → 11-character ID, `youtube-nocookie` embed, CSP `frame-src`, teacher live/ended controls, `ClassJoin` (unique per student + class per D-15), recording publication, `docs/KNOWN_LIMITS.md`.
- **Phase 5:** Attendance (unique class + student, pre-fill from joins per D-16, corrections table), CSV export (server-side scope), assessments/questions/attempts/answers, server timing, scoring, result publication.
- **Phase 6:** Fee plans/instalments/accounts, `FeeTransaction` ledger (transaction + row lock + idempotency key + unique receipt sequence), reversals, receipts, BullMQ fee-reminder queue only (D-26; idempotent jobs, stop when settled), in-app reminders, pending-fee warning that never blocks login (D-10).
- **Phase 7:** Daily check-in (unique student + IST date), deterministic planner, task history, Ranker access, feedback forms, student mobile polish.
- **Phase 8:** Notifications hardening, reports with defined queries, security review, k6 API load test (~300 students + Join-class burst, D-27), full test matrix, deployment docs, backups, final readiness verdict.
