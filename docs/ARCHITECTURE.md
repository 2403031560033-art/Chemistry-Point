# CoachingOS — Architecture (Phase 1)

## 1. Overview
CoachingOS is built as a **TypeScript modular monolith** (`backend/`) paired with a **React + Vite SPA** (`frontend/`), backed by **PostgreSQL** (via Prisma) and **Redis**.

```mermaid
flowchart LR
  subgraph Browser
    SPA["React + Vite SPA (Admin / Teacher / Student shells)"]
  end
  SPA -->|"HTTPS JSON /api/v1 (Bearer access token in memory + HttpOnly refresh cookie)"| API
  API["Express 5 Modular Monolith"] --> PG[("PostgreSQL (Prisma)")]
  API --> RD[("Redis (per-IP login rate limit)")]
```

- **No Socket.IO in V1 (D-26b).** Real-time views in later phases use TanStack Query polling (30–60 s).
- **No email provider in V1 (D-02).** Account provisioning and password resets are performed by Admin.

## 2. Backend layout (`backend/src/`)
- `config/env.ts` — Zod environment validation; fails fast on startup.
- `lib/` — Prisma singleton, Redis singleton, Pino logger with secret redaction, Argon2id password hashing + common-password blocklist, SHA-256 & CSPRNG helpers, standard HTTP response envelope, typed `AppError`.
- `http/` — declarative `RouteDef` (`method`, `path`, `access`, `csrf`, `handler`) and `registerRoutes` which wires authentication, CSRF, role & forced-password-change gates automatically.
- `policy/` — central RBAC and own-record helpers.
- `middleware/` — `authenticate` (verifies JWT *and* loads the live DB session + user on every request), `gate` (role + `mustChangePassword`), `csrfGuard`, `errorHandler`, `notFoundHandler`.
- `modules/auth/` — login, refresh rotation + reuse detection, logout, `/auth/me`, `/auth/change-password`, `/auth/sessions` list & revoke, per-IP failed-login limiter.
- `modules/users/` — Admin user provisioning, listing/search/filter, profile update, Admin password reset, status transitions (`ACTIVE` / `INACTIVE` / `ARCHIVED`) with the last-active-admin row lock.
- `modules/audit/` — append-only audit writer.
- `modules/health/` — `/api/v1/health` and `/api/v1/ready`.
- `scripts/` — `admin-bootstrap.ts` (D-03) and `admin-recover.ts` (D-02).

## 3. Frontend layout (`frontend/src/`)
- `design/tokens.ts` & `tailwind.config.ts` — Global Rules palette (D-29: brown `#3B241B`, beige `#F2E8DA`, soft white `#FFFCF7`, light blue `#8EC5FF`, deep text `#24150F`, secondary `#80695B`, pale blue `#DCEEFF`).
- `lib/api/client.ts` — typed API client; keeps access token in memory only, performs single-flight refresh on `401`, and routes `SESSION_REPLACED` / `SESSION_EXPIRED` to dedicated pages.
- `lib/auth/` — `AuthProvider` and `ProtectedRoute`.
- `layouts/` — `AdminShell` (desktop sidebar), `TeacherShell` (desktop sidebar), `StudentShell` (mobile-first bottom navigation). Only working Phase 1 pages are shown in navigation (D-30).
- `features/` — `SignInPage`, `ChangePasswordPage`, `ProfileSettingsPage`, `AdminOverviewPage`, `AdminUsersPage`, `AdminSettingsPage`, `TeacherDashboardPage`, `StudentHomePage`.
- `pages/errors/` — `UnauthorizedPage` (403), `SessionExpiredPage`, `SignedInElsewherePage` (D-51), `NotFoundPage`.
