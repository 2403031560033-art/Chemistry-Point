# CoachingOS

Single-institute coaching management and learning platform for **Chemistry Point, Jhansi** (Admin, Teacher and Student portals).

## Stack
- **Frontend:** React 18, Vite 6, TypeScript, Tailwind CSS 3, React Router 6, TanStack Query 5, React Hook Form, Zod.
- **Backend:** Node.js 22, Express 5, TypeScript (modular monolith).
- **Database:** PostgreSQL with Prisma ORM (`prisma/schema.prisma`, committed migrations in `prisma/migrations/`).
- **Rate limiting / Jobs:** Redis (`ioredis`, `rate-limiter-flexible`; BullMQ in Phase 6).
- **Design system:** Brown `#3B241B`, beige `#F2E8DA`, soft white `#FFFCF7`, light blue `#8EC5FF`, deep text `#24150F`, secondary text `#80695B`, pale blue `#DCEEFF` (D-29).

## Quick start (local development)

1. Copy `.env.example` to `.env` in the repository root and set `JWT_ACCESS_SECRET` (at least 32 characters).
2. Start PostgreSQL (host port `5433`) and Redis (host port `6380`), e.g. with `docker compose up -d` (see [docs/SETUP.md](./docs/SETUP.md)).
3. Install dependencies and apply database migrations:
   ```bash
   npm install
   npm run db:migrate
   ```
4. Bootstrap the first administrator account (one-time server command, D-03):
   ```bash
   npm run admin:bootstrap -- --login ADMIN-01 --name "Institute Admin" --password "<InitialTempPassword>"
   ```
5. Start the API and web app:
   ```bash
   npm run dev:backend
   npm run dev:frontend
   ```
6. Quality gates:
   ```bash
   npm run lint
   npm run typecheck
   npm test
   npm run build
   npm run test:e2e
   ```

## Documentation
- [docs/SETUP.md](./docs/SETUP.md) — Local environment, database migrations, first-admin bootstrap & main-admin recovery CLI
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System architecture & request flow
- [docs/DATABASE.md](./docs/DATABASE.md) — PostgreSQL schema, constraints, indexes & audit trigger
- [docs/API.md](./docs/API.md) — Phase 1 API specification
- [docs/RBAC.md](./docs/RBAC.md) — Role-based access control & session model
- [docs/TESTING.md](./docs/TESTING.md) — Test suite & verification commands
- [docs/PHASE_STATUS.md](./docs/PHASE_STATUS.md) — Phase status & Phase 1 report
- [docs/SECURITY_AUDIT.md](./docs/SECURITY_AUDIT.md) — Threat model & Phase 1 verification findings
- [docs/DECISIONS_REQUIRED.md](./docs/DECISIONS_REQUIRED.md) — Recorded product-owner decisions & open questions for Phases 2–8
