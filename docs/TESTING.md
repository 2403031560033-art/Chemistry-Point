# CoachingOS — Testing Guide (Phase 1)

## Test suites
1. **Backend integration & security tests** (`backend/test/phase1.test.ts`, Vitest + Supertest against real PostgreSQL `coachingos_test` and Redis):
   - Health & readiness checks (`/health`, `/ready`)
   - Login by case-insensitive ID for `ADMIN`, `TEACHER`, `STUDENT`; HttpOnly cookie flags (D-01, D-47)
   - Rejection of email/phone in the login ID field (D-01)
   - Identical generic `401 INVALID_CREDENTIALS` for wrong password, unknown ID, `INACTIVE` and `ARCHIVED` accounts (D-10)
   - Expired access token (`TOKEN_EXPIRED`) and tampered token (`UNAUTHENTICATED`)
   - Refresh token rotation and reuse detection (`AUTH_REFRESH_REUSE_DETECTED`)
   - 7-day absolute session expiry from login (D-44)
   - Single active session for Student and Teacher (`SESSION_REPLACED` on the old device immediately, D-04, D-51)
   - Unlimited concurrent sessions for Admin (D-04)
   - Forced password change gate (`403 PASSWORD_CHANGE_REQUIRED`) and rejection of reusing the Admin-set password (D-02, D-43)
   - Password rules enforcement (minimum 8 chars, common-password blocklist, not equal to login ID, D-43)
   - Admin password reset: revokes active sessions, forces password change at next login, writes audit without password or hash (D-02, D-45)
   - Reset permissions: Teacher/Student denied (`403`), Admin self-reset blocked (`400`), Admin-on-Admin reset allowed (D-48)
   - Response scan: no endpoint ever returns `passwordHash` or plaintext passwords
   - Status transitions (`ACTIVE` / `INACTIVE` / `ARCHIVED`), default hiding of archived accounts, restoration, and permanent reservation of login IDs (D-10, D-49)
   - Last-active-admin concurrency guard (`SELECT ... FOR UPDATE`, `409 LAST_ACTIVE_ADMIN`, D-39)
   - Admin provisioning another Admin with full access (D-39)
   - Server CLI commands: `admin-bootstrap` (creates first admin, refuses second run, D-03) and `admin-recover` (recovers admin, revokes sessions, refuses non-admin, D-02)
   - Per-IP failed-login rate limiting in Redis; no account lockout (D-46)
   - Route-registry verification: no public signup/forgot-password/unlock routes exist, and every non-public route rejects unauthenticated callers
   - Strict Zod DTO validation blocking mass assignment and role escalation
   - Role-level and own-record session isolation (`403` on Admin APIs for Teacher/Student; `404` when revoking another user's session)
   - Pino log redaction spy proving passwords and tokens are never logged
   - Startup environment validation (`EnvError` on missing/weak `JWT_ACCESS_SECRET` or insecure production cookies)
   - Database trigger `audit_log_immutable` blocking `UPDATE` and `DELETE` on `AuditLog`

2. **Frontend component & guard tests** (`frontend/src/test/phase1.test.tsx`, Vitest + React Testing Library):
   - Unauthenticated route redirect to `/sign-in`
   - Wrong-role redirect to `/unauthorized` (`403`)
   - `mustChangePassword` redirect to `/change-password`
   - Sign-in form ID label, absence of forgot-password link, client validation and generic error alert
   - Single-flight token refresh on concurrent `401` responses and redirect to `/signed-in-elsewhere` on `SESSION_REPLACED`

3. **End-to-end browser smoke test** (`frontend/e2e/phase1.spec.ts`, Playwright):
   - Bootstraps first admin via CLI → signs in → completes forced password change → creates Teacher and Student accounts → Teacher and Student each sign in and complete forced password change → Student blocked from `/admin` (`403`) → Admin resets Student password → Student's open session is immediately signed out.

## Commands
```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```
