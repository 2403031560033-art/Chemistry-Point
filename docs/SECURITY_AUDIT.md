# CoachingOS — Security Audit (Plan Level, Phase 0)

**State:** no code exists, so there are no implementation findings yet. This document records the **threat model, the required controls, and when each control is built and tested**. Each later phase appends a "Findings" section with real evidence.

## 1. Assets and actors
| Asset | Sensitivity |
|---|---|
| Student and guardian personal data (mostly **minors**) | High |
| Credentials, sessions, reset tokens | Critical |
| Fee ledger, receipts | High (financial integrity) |
| Assessments (questions/answers before release), results | High |
| Notes/material in Supabase | Medium (institute IP) |
| YouTube video IDs for live/recorded classes | Medium (unlisted, shareable by design) |
| Audit logs | High (integrity) |
| Secrets: JWT secret, Supabase service-role key, DB URL, Redis URL, email key | Critical |

Actors: anonymous internet user; student (curious about other students' data or answers); teacher (outside their assigned scope); admin (trusted, but actions must be audited); a compromised browser; a leaked link.

## 2. Threats and planned controls
| # | Threat | Control | Phase | Test |
|---|---|---|---|---|
| T1 | Public admin/student signup | No signup routes; CLI bootstrap only; route-registry test | 1 | P1 tests 10, 12 |
| T2 | Credential stuffing / brute force | Per-IP failed-login rate limit in Redis (generous threshold for shared WiFi/NAT, D-46; no account lockout), Argon2id password hashing, generic errors, timing-equalised unknown-user path | 1 | P1 test 19 |
| T3 | Token theft / replay | Access token in memory, short TTL; refresh token HttpOnly/Secure/SameSite, hashed in DB, rotated, reuse ⇒ family revoke | 1 | P1 tests 3–6 |
| T4 | CSRF on cookie endpoints | Origin allowlist + custom header (double-submit if cross-site, D-05) | 1 | Integration test without the header ⇒ 403 |
| T5 | Role escalation / mass assignment | Strict Zod DTOs (`.strict()`); role not writable via any endpoint; explicit Prisma `select`/`data` mapping | 1–2 | P1 test 13 |
| T6 | Broken object-level authorization (IDOR) | Central policy; every query scoped by actor (teacher via assignments, student via `userId`); deny by default | 1+ | Permission matrix; P1 tests 14–16 |
| T7 | Disabled user keeps access | User loaded per request; sessions revoked on status change | 1 | P1 test 9 |
| T8 | Secret leakage | Secrets only in backend env; Zod env; `VITE_` vars never hold secrets; grep `frontend/dist` for key patterns; pino redaction | 1+ | P1 test 17, AC10 |
| T9 | Password reset abuse (D-02: no self-service reset) | Only Admin can reset (and only via an authenticated endpoint); reset forces a change and revokes the target's sessions; audited without the password; main-admin recovery only via a server CLI; no `/forgot-password` route | 1 | P1 tests 11, 12, 18, 20 |
| T9b | Shared/stolen session (D-04) | One active session per Student/Teacher; the session is checked on every request so a replaced session is cut off immediately; 7-day expiry | 1 | P1 tests 6–7 |
| T10 | Private files exposed | Private buckets; service key backend-only; signed URLs with short TTL after a permission check; no public-URL fallback | 3 | Bucket-public check; wrong-batch denial; expiry test |
| T11 | Malicious upload | Size cap, extension + magic-byte allowlist, random object names, `Content-Disposition: attachment`, no server-side execution; malware scan per D-24 | 3 | Upload rejection tests |
| T12 | XSS via YouTube link / injected iframe | Parse URL, allowlist host, extract 11-char ID, store ID only, build the embed URL server-defined; CSP `frame-src` nocookie only; React escaping, no `dangerouslySetInnerHTML` | 4 | Link-validation tests (`javascript:`, `data:`, look-alike hosts, extra params) |
| T13 | Video access by non-enrolled users | Video ID returned only to an active enrolment + published class. **Residual risk:** unlisted links can be shared, so this is accepted and documented | 4 | Wrong-batch / unpublished tests |
| T14 | Assessment answer leakage | Student DTOs exclude `correctAnswer` until release; server timing; attempt limits | 5 | Answer-leak tests |
| T15 | CSV / report data leakage | Server-side scope filters; CSV formula-injection escaping (`=`,`+`,`-`,`@` prefixed) | 5, 8 | CSV scope test |
| T16 | Ledger tampering / double posting | Append-only transactions, reversals only, DB transaction + row lock, idempotency key, unique receipt numbers, audit | 6 | Concurrency + duplicate tests |
| T17 | Duplicate or false reminder delivery | Idempotent job IDs; balance re-check; no "sent" claim without provider confirmation | 6 | Reminder stop test |
| T18 | Audit log tampering | DB trigger blocks UPDATE/DELETE; no repository methods | 1 | Trigger test |
| T19 | Injection | Prisma parameterised queries; ban `$queryRawUnsafe` via lint rule; validated inputs | 1+ | Lint rule + review |
| T20 | Clickjacking / headers | Helmet; `frame-ancestors 'none'`; HSTS in prod | 1, 8 | Header test |
| T21 | CORS misconfiguration | Exact-origin allowlist with credentials; no `*` | 1 | Test disallowed origin |
| T22 | Dependency vulnerabilities | `npm audit` in gates; lockfile committed | 1+, 8 | Report output |
| T23 | Privacy of minors' data | Minimal collection; guardian data admin-only; retention policy per D-37; IP stored for audit only, policy documented | 2, 8 | Review |
| T24 | DoS on join burst / login | Rate limits per user; indexed unique `ClassJoin` upsert; k6 test | 4, 8 | k6 scenario |

## 3. Known residual risks (to tell the client)
1. Unlisted YouTube links can be forwarded by a student (Final Decisions §4).
2. YouTube may show ads or suggested videos.
3. Live attendance relies on the **Join** press plus teacher review. Pressing Join does not prove the student watched.
4. No email provider in V1 (D-02). A user who forgets their password must contact the office, where Admin sets a new one. Fee reminders reach users only inside the app (D-25 open).
5. Admin knows the initial and reset passwords they type. This is mitigated by the forced change at next login (D-02, D-45).
6. Supabase offers no malware scanning (D-24).

## 4. Findings
- **Phase 0:** no code, so there are no implementation findings. Document-level issue: the PRD still specifies LiveKit token flows, LiveKit webhooks and S3 presigning. These are removed by the Final Decisions and must not be built.
- **Phase 1 (verified 2026-11-18):**
  - **T1 (No public signup):** Verified by route-registry test (`backend/test/phase1.test.ts` Test 20) and `admin:bootstrap` CLI test (Tests 17–18).
  - **T2 (Brute force / D-46):** Per-IP failed-login rate limiter in Redis verified (Test 19). Account lockout (`failedLoginCount`, `lockedUntil`, `/unlock`, `USER_UNLOCKED`, `AUTH_LOCKED`) was removed per product-owner decision D-46 (`20261118000001_remove_account_lockout`). Unknown login IDs run a dummy Argon2id verification to prevent timing enumeration.
  - **T3 & T9b (Tokens & single session):** Access token held in memory only; refresh token in `HttpOnly; SameSite=Lax; Path=/api/v1/auth` cookie, hashed with SHA-256 in PostgreSQL, rotated on refresh with reuse detection (Test 5). Single active session for Student/Teacher with immediate `SESSION_REPLACED` cutoff verified (Test 7). 7-day absolute session expiry verified (Test 6).
  - **T4 (CSRF):** `X-Requested-With: CoachingOS` + `Origin` allowlist enforced on `/api/v1/auth/refresh`.
  - **T5 & T6 (RBAC & mass assignment):** Strict Zod schemas (`.strict()`) reject unexpected fields (`role`, `status`, `mustChangePassword`) with `400 VALIDATION_ERROR` (Test 21). Role-level and own-session boundaries verified (Tests 22–23).
  - **T7 (Deactivation / Archive):** `INACTIVE` and `ARCHIVED` statuses immediately revoke sessions and block login (Test 14). Last-active-admin concurrency guard (`SELECT ... FOR UPDATE`) verified (Test 15).
  - **T8 (Secrets & log redaction):** Pino redaction verified via logger spy (Test 24); `UserDto` scan verified no `passwordHash` leak (Test 13); `frontend/dist` bundle scan returned `0` secret matches.
  - **T9 (Admin password reset):** Admin reset revokes target's active sessions, sets `mustChangePassword = true`, and logs `ADMIN_PASSWORD_RESET` without plaintext or hash (Test 11).
  - **T18 (Immutable audit log):** PostgreSQL trigger `audit_log_immutable` verified to block `UPDATE` and `DELETE` on `"AuditLog"` (Test 26).
  - **Open critical/high issues in Phase 1:** None.
- **Phase 2 (verified 2026-11-19):**
  - **T5 (Mass assignment & role/scope escalation):** All Phase 2 schemas use `.strict()`. Passing `capacity` on batches (D-11), `courseIds` directly on students (D-07), or `name`/`loginId`/`subjectId`/`batchIds` on `PATCH /api/v1/auth/profile` (D-40) is rejected with `400 VALIDATION_ERROR` (`backend/test/phase2.test.ts` Tests 3, 4, 6).
  - **T6 (IDOR / Batch & course scope enforcement, D-06, D-07, D-08, D-10):** Teacher attempting to view an unassigned batch, filter students by an unassigned batch, or view a student not in their assigned batches receives `403 FORBIDDEN` (Tests 5, 7). Removing a teacher from a batch revokes their access immediately (Test 7). Student attempting to view another batch, another student's profile, or a course not linked to their active enrolments (including after an enrolment is ended/dropped) receives `403 FORBIDDEN` (Tests 5, 8). Teacher and Student calling any of the 30+ `/api/v1/admin/*` routes receive `403 FORBIDDEN` (Test 8). Archived teachers and students cannot log in and their sessions are immediately revoked (Test 9).
  - **Enrolment integrity & atomicity (D-09, D-11):** Partial unique index `Enrolment_student_batch_active_key` (`WHERE status = 'ACTIVE'`) enforces at the database level that a student cannot hold two active enrolments in the same batch while permitting multiple active enrolments across different batches (e.g. Normal + Ranker) and full transfer history (Test 4). Failed batch transfers roll back atomically without leaving a half-done state (Test 10).
  - **Open critical/high issues in Phase 2:** None.
- **Phase 3 (verified 2026-11-19):**
  - **T10 (Private Supabase Storage & short-TTL signed URLs, D-21, D-22, D-24):** All study materials are stored in the private Supabase bucket `SUPABASE_BUCKET_MATERIALS`. Direct unauthenticated access to `/storage/v1/object/public/...` is denied by Supabase (`400`/`403`). Students and teachers can only download via `GET /api/v1/files/:id/access`, which checks batch assignment / active enrolment + `isPublished = true` before issuing a 5-minute (`300s`) signed link (`backend/test/phase3.test.ts` Tests 3, 5).
  - **T11 (File upload validation by real binary content, D-23, D-41):** `validateMaterialBuffer()` inspects actual magic bytes and container markers (`%PDF-`, PNG signature, JPEG `FF D8 FF`, OOXML ZIP with `word/` or `ppt/` + `[Content_Types].xml`, and OLE2 Compound Document with `WordDocument` or `PowerPoint Document` stream markers) and enforces the 25 MB limit (`26,214,400` bytes). An `.exe` (`MZ`) or `.html` (`<script>`) disguised with a `.pdf` filename and `application/pdf` MIME header is rejected with `415 UNSUPPORTED_FILE_TYPE` before touching Supabase Storage (Test 3).
  - **T8 (Supabase service-role key protection):** `SUPABASE_SERVICE_ROLE_KEY` is loaded only on the backend (`backend/src/config/env.ts`), redacted in Pino logs (`backend/src/lib/logger.ts`), excluded from `.env.example` (placeholders only), and verified absent (`0` hits) in `frontend/dist`.
  - **T12 (YouTube link validation, D-12):** `extractYouTubeVideoId()` accepts only `youtube.com` / `youtu.be` URLs (or an exact 11-char ID) and rejects look-alike domains (`vimeo.com`, `evil-youtube.com`, `javascript:`), storing only the 11-char video ID in PostgreSQL (Tests 1, 4).
  - **D-38 (Scheduling conflict guard & audited Admin override):** Overlapping batch or teacher classes are blocked (`409 SCHEDULE_CONFLICT`). Teachers cannot override (`400 VALIDATION_ERROR` via `.strict()`). Admin can override only with a non-empty `conflictOverrideReason`, which writes `CLASS_CONFLICT_OVERRIDDEN` to `AuditLog` (Test 2).
  - **FIX 3 (Replace-file order & failure safety):** `MaterialsService.replaceFile` uploads the new file first, updates the DB inside a transaction, and deletes the old object only after DB commit (outside the DB rollback catch block so a cleanup error cannot delete the newly committed object). Verified by `backend/test/phase3.test.ts` Test 7.
  - **Open critical/high issues in Phase 3:** None.
- **Phase 4 (verified 2026-11-20):**
  - **T12 & D-14 (YouTube embed XSS prevention & raw link suppression):** Embed URLs are constructed strictly server-side from the validated 11-char video ID as `https://www.youtube-nocookie.com/embed/<id>?autoplay=0&rel=0&modestbranding=1`. Raw `youtubeUrl` is never returned in student schedule or student recorded lecture responses, and `embedUrl` is withheld on scheduled/draft/ended classes (`backend/test/phase4.test.ts` Tests 1, 4).
  - **T13 & D-15 (Live join & player authorization + deduplication):** `POST /api/v1/student/classes/:id/join` and `GET /api/v1/student/classes/:id/player` verify active batch enrolment, `isPublished = true`, `classType = LIVE`, and `status = LIVE` (`403` for other-batch/unpublished; `400` for `OFFLINE` or non-`LIVE`). Unique index `(classId, studentUserId)` with `upsert(..., update: {})` guarantees one record per student per class preserving the first `joinedAt` timestamp (Test 3).
  - **D-16 (Forward-only status state machine & audited Admin end):** Backwards status transitions (`LIVE → SCHEDULED`, `COMPLETED → LIVE`, `CANCELLED → LIVE`) are rejected (`400 INVALID_STATUS_TRANSITION`) on both `/status` and generic `PATCH`. Admin ending a `LIVE` class requires a non-empty reason and writes `CLASS_STATUS_CHANGED` to `AuditLog` (Test 2).
  - **Known residual risks documented:** Recorded in `docs/KNOWN_LIMITS.md` (unlisted links shareable, YouTube ads/suggestions, Join ≠ proof of watch time, no two-way video/hand-raise in V1).
  - **Open critical/high issues in Phase 4:** None.



