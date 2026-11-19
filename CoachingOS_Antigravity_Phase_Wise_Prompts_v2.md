# CoachingOS — Antigravity Phase-wise Prompts (v2)

**Scope:** Phases 0–8. **Use:** paste one phase at a time. Never run all phases in one go.
**Replaces:** the older Antigravity master prompt and Master Implementation Directive. Their rules are included below.

## How to use
1. Open the existing CoachingOS repository in Antigravity.
2. Attach: the PRD, `CoachingOS_Final_Decisions_and_System_Flow.md`, the three dashboard screenshots.
3. Paste **Global Rules** as project instructions.
4. Run Phase 0, review it, then approve Phase 1. Continue one phase at a time.
5. Run the **Handoff Review** after every phase.

---

# GLOBAL RULES (apply to every phase)

```text
You are the lead engineer for CoachingOS, a single-institute coaching management and learning platform with three portals: Admin, Teacher and Student.

SOURCE OF TRUTH
- The PRD is the product source of truth.
- CoachingOS_Final_Decisions_and_System_Flow.md OVERRIDES the PRD for the database, live classes and file storage.
- If any other conflict appears, write it in docs/DECISIONS_REQUIRED.md and ask. Do not invent a resolution.

WORK RULES
- Inspect the repository before changing it. Keep verified working code. Do not rewrite blindly.
- Do only the current phase, then stop.
- A screen is not a finished feature. Finished means: UI, API, permission check, saved data, validation, error handling and tests.
- No fake data, fake success, mock APIs or non-working buttons. If a service or key is missing, build a safe boundary and mark the check BLOCKED.

FINAL STACK
- Frontend: React, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod.
- Backend: Node.js, Express, TypeScript. Modular monolith: routes, controllers, services, validation, data layer kept separate.
- Database: PostgreSQL with Prisma (migrations in version control). No MongoDB.
- File storage: Supabase Storage, private buckets only. Postgres keeps the path and details.
- Live classes: YouTube Live (unlisted) on the client's channel, shown in an embedded player. NO LiveKit, WebRTC, Egress or recording pipeline.
- Jobs: Redis + BullMQ (fee reminders). Socket.IO only where truly needed.

SECURITY
- Roles: ADMIN, TEACHER, STUDENT. Check role AND record ownership on every backend endpoint. Frontend guards are only for user experience. Deny by default.
- No public admin signup. Safe one-time first-admin setup. Admin creates all accounts; students cannot self-register.
- Secrets stay on the backend. The Supabase service-role key is never sent to the browser. Never log passwords or tokens.
- Validate all inputs and uploads (type, size, real content). Files are private; give access only through short-lived signed links after a permission check.
- Money is integer paise. Posted payments are never edited or deleted; fix mistakes with reversal entries. Make payment and job operations idempotent.
- Audit sensitive admin and money actions. Never show one student's data to another.

NO AI. The study planner is rules-based. No AI APIs or chatbots.
NO PAYMENT GATEWAY in Version 1.

DESIGN
Keep the layout and workflows of the supplied screenshots, but replace the purple styling with: brown #3B241B (navigation, headings, main buttons), beige #F2E8DA (page background), soft white #FFFCF7 (cards), light blue #8EC5FF (accents, links, focus; use dark text on it), deep text #24150F, secondary text #80695B, pale blue #DCEEFF. Green/amber/red only for success/warning/error. Admin and Teacher are desktop-first; Student is mobile-first; all responsive and accessible.

QUALITY GATES (every phase)
Run lint, type check, tests and build. Verify the real workflow, saved data, permissions and empty/loading/error states. Report the exact commands and real results. Never say a test passed if it was not run.

PHASE REPORT (end of every phase)
What was reused, what changed, files changed, tables and indexes, APIs, tests and results, known bugs, open decisions, credentials needed, remaining work. Update docs/PHASE_STATUS.md and the technical docs. Then stop.
```

---

# PHASE 0 — AUDIT AND PLAN

```text
Execute Phase 0 only. Do not build features.

1. Inspect the whole repository: structure, frontend routes and components, backend routes and services, data models, authentication, file uploads, live class code, jobs, environment config, tests, deployment.
2. Run the app and existing tests without destructive changes. Record baseline results.
3. List every PRD module: authentication, students, teachers, courses, batches, enrolments, schedules, live classes, recordings, notes, attendance with CSV export, tests and quizzes, results, fees, manual payments, receipts, reminders, Ranker Batch, feedback, daily check-in, planner, notifications, reports, audit logs, settings.
4. Mark each: COMPLETE AND VERIFIED / NEEDS FIXES / PARTIAL / NOT IMPLEMENTED / BLOCKED, with code or test evidence. A screenshot is not evidence.
5. Audit the three portals separately and check authentication (login, tokens, reset, bootstrap, role checks, rate limiting) from the code, not assumptions.
6. List what must change to follow the Final Decisions: MongoDB to PostgreSQL and Prisma, LiveKit to YouTube Live, old storage to Supabase Storage. Give the migration risk for each.
7. Create: docs/CURRENT_STATE_AUDIT.md, IMPLEMENTATION_PLAN.md, TECHNICAL_GAPS.md, SECURITY_AUDIT.md, DECISIONS_REQUIRED.md, PHASE_STATUS.md.

EXIT: every module has an evidence-based status, baseline is recorded, the migration plan is clear, Phase 1 scope is defined. Stop and wait for approval.
```

# PHASE 1 — FOUNDATION, LOGIN AND PERMISSIONS

```text
Execute Phase 1 only. Reuse verified code.

FOUNDATION
- Set up PostgreSQL with Prisma, migrations, environment validation, logging, health check, central error handling and a typed API client.
- Remove MongoDB code only as documented in the Phase 0 plan.

LOGIN
- Login and logout for all three roles, strong password hashing, short-lived access tokens, rotating refresh tokens with reuse detection, session tracking and revoke, password reset with single-use expiring tokens, activate/deactivate accounts, login rate limiting, safe generic errors.

ACCOUNTS
- No public admin signup. One-time secure first-admin setup, documented.
- Admin creates teacher and student accounts. Block role escalation.

PERMISSIONS
- One central policy for ADMIN, TEACHER, STUDENT. Check role and ownership on every endpoint.
- Teacher: assigned batches, courses, classes and students only. Student: own data only. Admin: whole institute.

FRONTEND
- Sign-in page, role-based app shells, protected routes, session-expired and unauthorized states, accessible forms, design tokens applied.

AUDIT: log login security events and account/role changes.

TESTS: good and bad login, expired token, refresh rotation and reuse, logout, reset expiry, disabled account, admin provisioning, public signup blocked, student reading another record, teacher on unassigned batch, student on admin API, role escalation.

EXIT: all three roles log in through approved accounts, backend permissions are tested, no secrets leak, setup steps are documented. Stop.
```

# PHASE 2 — STUDENTS, TEACHERS, COURSES, BATCHES, ENROLMENTS

```text
Execute Phase 2 only. Read the PRD and the Phase 1 report.

- Students: create, view, edit, activate/deactivate, archive. Search, filter, sort, paginate, detail view, batch links. No duplicate accounts.
- Teachers: create and edit profiles, activate/deactivate, assign to batches and courses, restrict to assigned scope.
- Courses and batches: create, edit, activate, complete, archive. Link course, batch and teacher. Use dates and capacity only if the PRD defines them.
- Enrolments: Admin enrols students in batches. No duplicate active enrolment. Keep enrolment history. If transfer or withdrawal rules are missing from the PRD, record a decision request; do not invent policy.
- Use proper Prisma relations, unique constraints, indexes, server-side validation and audit events. Protect against mass assignment.
- UI: Admin tables and forms; Teacher assigned-batch views; Student enrolled-course views.

TESTS: permissions for each CRUD action, duplicates, invalid references, inactive accounts, teacher scope, student self-scope, enrolment changes, saved data.

EXIT: Admin manages all core records end to end; Teacher and Student views are correctly scoped; tests pass. Stop.
```

# PHASE 3 — CLASS SCHEDULE, NOTES AND STUDY MATERIAL

```text
Execute Phase 3 only.

SCHEDULE
- Admin manages the schedule. Teacher manages only classes they are assigned.
- Validate date, time, duration, batch, course, teacher. Detect conflicts for teacher and batch. Use one institute time zone everywhere.
- Students see only published classes of their enrolled batches.

NOTES AND MATERIAL (Supabase Storage)
- Teachers upload notes and study material linked to course, batch and class. Track uploader, time and visibility.
- Store files in a PRIVATE Supabase bucket. Save only path, name, size and type in PostgreSQL.
- Validate file type, size and real content; do not trust the browser's file type.
- Students download only published files of their active enrolment, through short-lived signed links created by the backend. No public bucket. The service-role key stays on the backend.

RECORDED LECTURE RECORDS
- Create the table and API for recorded lectures that hold a YouTube link. The YouTube part is built in Phase 4.

DASHBOARDS: Admin upcoming classes; Teacher today's schedule and uploads; Student tomorrow's class, schedule and files.

TESTS: time zone edges, conflicts, teacher scope, unpublished files, wrong-batch access, upload checks, signed-link expiry, saved data.

EXIT: a schedule and a published file can be created and are reachable only by eligible students. Stop.
```

# PHASE 4 — YOUTUBE LIVE CLASSES AND RECORDINGS

```text
Execute Phase 4 only. Do not add LiveKit, WebRTC or any recording pipeline.

HOW IT WORKS
- The teacher starts an unlisted YouTube Live on the client's channel and pastes the link when scheduling the class.
- The student logs in, sees the class and presses "Join class". The platform shows an embedded player.
- After class YouTube saves the recording. The teacher publishes the same link as the recorded lecture. We do not store video files.

BUILD
- Accept only valid YouTube links (youtube.com or youtu.be). Extract and store the video ID, never the raw URL. Render only a privacy-enhanced embed (youtube-nocookie) built from the stored ID. Reject everything else.
- Show the link and player only to students of that batch with an active enrolment, and only when the class is published.
- Show honest class states: scheduled, live (set by the teacher), ended. Do not claim a class is live unless the teacher marked it.
- Save a join record (student, class, time) when the student presses "Join class". Avoid duplicate records.
- Teacher can mark the class live or ended, change the link, and publish the recording link as a recorded lecture. Students see recordings only for their batch.
- Document the limits in docs/KNOWN_LIMITS.md: unlisted links can be shared, ads or suggested videos may appear, YouTube does not tell us who watched, no hand-raise or two-way video in V1.

TESTS: link validation (reject bad and script-like links), student of another batch denied, unpublished class hidden, duplicate join handling, teacher scope, recording visibility.

EXIT: an assigned teacher can run a class through YouTube, enrolled students can join from the platform, join records are saved, recordings appear for the right batch. Stop.
```

# PHASE 5 — ATTENDANCE, TESTS, QUIZZES, RESULTS

```text
Execute Phase 5 only.

ATTENDANCE
- Teacher marks attendance only for assigned batches and valid sessions. Admin has institute-wide access.
- For live classes, pre-fill from Phase 4 join records. The teacher reviews and finalises. Do not mark anyone present without that review.
- Use only the statuses defined in the PRD. No duplicate record per student and session. Corrections keep an audit history.
- Students see only their own attendance. CSV export applies server-side filters and permissions.

TESTS AND QUIZZES
- Admin and Teacher create tests in their permitted scope. Use the question types and scoring from the PRD. Validate marks, options, correct answers, timing and publication.
- Students attempt only tests of their enrolled batch, within time windows and attempt limits. Save attempts safely if interrupted. Never expose answers before release.

RESULTS
- Calculate scores on the server. Control visibility by publish state. Student sees only own published results. Do not invent rank or percentile formulas.

TESTS: duplicate attendance, unauthorized scope, CSV leakage, review-before-present rule, timing, attempt limits, answer leakage, scoring, result visibility, interrupted submission.

EXIT: saved records, role-scoped APIs, verified tests, CSV contains only authorised data. Stop.
```

# PHASE 6 — FEES, MANUAL PAYMENTS, REMINDERS

```text
Execute Phase 6 only. Version 1 has NO payment gateway.

- Fee plans and instalments set by Admin as per the institute's policy. Do not invent discounts, late fees, taxes or refund rules.
- Admin records payments manually: cash, UPI, bank transfer, cheque. Save amount (integer paise), date, method, reference, receipt number, recorder, notes.
- Use PostgreSQL transactions and idempotency. Never edit or delete a posted payment; correct mistakes with reversal and replacement entries. Block overpayment unless policy allows.
- Calculate total, paid and outstanding from ledger entries on the server.
- Unique receipt numbers and printable receipts using institute details from settings. Make no legal or tax claims.
- Reminders with Redis + BullMQ: idempotent, stop when settled, track attempts. Do not claim SMS, WhatsApp or email delivery without a configured provider that confirms it. In-app reminders are allowed.
- Admin manages fees. Teachers have no fee access. Students see only their own fee status and receipts.
- Audit plan changes, payments, reversals, receipts and reminder settings.

TESTS: paise maths, instalments, partial and full payment, duplicate submission, rollback, reversal, recalculation, receipt uniqueness, reminder stop, unauthorized access, two payments at the same time.

EXIT: a manual payment updates ledger, receipt and balance together; reversals are audited; students see only their own money data. Stop.
```

# PHASE 7 — CHECK-IN, STUDY PLANNER, RANKER BATCH, FEEDBACK

```text
Execute Phase 7 only.

DAILY CHECK-IN: collect the PRD fields (yesterday's study time, today's available time, strong topics, weak topics, completed topics, pending lectures, upcoming tests, today's goal). Validate, and allow one check-in per day in the institute time zone.

PLANNER (rules-based, no AI)
- Create tasks only after a valid check-in. Prioritise weak topics, pending lectures, revision and practice by clear rules, and consider upcoming tests.
- Never exceed the available study minutes. No duplicate tasks. Give a simple reason for each task.
- Allow complete, skip, edit and reschedule. Keep task history.

RANKER BATCH: Admin controls access as per the PRD. Teacher sees assigned scope only. Students see resources only when authorised. Enforce in the API and for files. Do not invent eligibility or ranking formulas.

FEEDBACK: use the Google Forms links workflow only as specified. If not configured, show that state; never fake success.

STUDENT MOBILE: Home, Schedule, Courses, Planner, Profile; tomorrow's class, join live, recordings, notes, tests, attendance, fees, check-in. Touch-friendly; no admin-style tables.

TESTS: check-in rule, time zone edges, time budget, same input gives same plan, duplicate prevention, completion and reschedule, Ranker access, feedback link, mobile navigation.

EXIT: check-in produces a valid plan within the time given; Ranker and feedback follow real permissions. Stop.
```

# PHASE 8 — SECURITY, TESTING, RELEASE

```text
Execute Phase 8 only. Stabilise Phases 0–7. Add no new scope.

NOTIFICATIONS: only approved channels, scoped to the right recipient, idempotent jobs with retries. No delivery claim without provider confirmation.

REPORTS: use real database records only; define each metric's query; enforce filters and permissions on the server; honest empty states.

SECURITY REVIEW: login and sessions, access to other people's records, validation, mass assignment, XSS, CSRF, CORS, rate limits, uploads, Supabase bucket privacy and signed-link expiry, YouTube link handling, secrets, dependency vulnerabilities, audit logs, money integrity. Fix critical and high issues or list them as release blockers.

PERFORMANCE: indexes, queries, pagination, repeated-query problems, payload size, health checks, backups. Run a basic load test on the API (about 300 students logging in and browsing). YouTube carries the video, so no video load test.

TESTS: unit, API, permission matrix, end to end, regression, build, security.

Critical journeys:
1. Admin first login and account creation.
2. Admin creates course, batch, enrolment.
3. Teacher sees assigned batch only.
4. Teacher schedules a class with a YouTube link and uploads notes.
5. Student sees only enrolled and published items.
6. Student joins the class; join record saved.
7. Recording link published; only that batch can watch.
8. Teacher finalises attendance.
9. Student takes a test and sees the published result.
10. Admin records a manual payment; balance and receipt update.
11. Student sees only own fees.
12. Student check-in gives a valid plan.
13. Unauthorized access is denied everywhere.

DEPLOYMENT: environment template with placeholders; PostgreSQL and Prisma migration steps; Supabase bucket and policy setup; Redis and worker setup; HTTPS and secure cookies; build and start commands; health checks; backup and restore steps; monitoring; rollback; first-admin setup. Note that the client pays for the domain, hosting and database.

DOCS: update README.md and docs/ (PRD, ARCHITECTURE, DATABASE, API, RBAC, DEPLOYMENT, TESTING, KNOWN_LIMITS, SECURITY_AUDIT, PHASE_STATUS, DECISIONS_REQUIRED).

FINAL REPORT: verified features, incomplete or blocked items, bugs, test commands and results, security findings, credentials needed. Decide READY / READY WITH KNOWN LIMITATIONS / NOT READY from evidence. Stop.
```

---

# HANDOFF REVIEW (run between phases)

```text
Before the next phase:
1. Re-open the current phase and its exit criteria.
2. For each feature claimed complete, name its screen, API, service logic, database table, permission rule and test.
3. Re-run the critical tests and report real results.
4. Check the git diff for accidental deletions, unrelated changes, secrets and generated files.
5. Verify docs/PHASE_STATUS.md and the technical docs.
6. List unfinished work, blockers and risks.
7. Do not continue if a critical exit criterion fails.
Never say "fully complete" without evidence.
```

# BUG FIX PROMPT

```text
Fix this CoachingOS bug without breaking other modules.
Reproduce it first and state expected versus actual behaviour. Check the screen, API, service, database, permissions and logs. Find the root cause. Make the smallest solid fix, no frontend-only patch. Add a test that fails before and passes after. Verify permissions and ownership. Run tests, type check and build. Check the diff for unrelated changes. Report the cause, files changed, tests and remaining risk.
```

# UI REVIEW PROMPT

```text
Review the CoachingOS UI against the screenshots and the final design system (brown #3B241B, beige #F2E8DA, light blue #8EC5FF, soft white #FFFCF7, deep text #24150F, secondary text #80695B, pale blue #DCEEFF). Keep the screenshot layout and workflows; no purple styling. Admin and Teacher desktop-first, Student mobile-first. Check navigation, spacing, cards, tables, forms, contrast, keyboard focus, overflow, touch targets, and loading, empty, error and success states. Do not change business logic or invent screens. First report the gaps, then fix the approved ones using shared tokens and reusable components.
```

# FINAL CHECKLIST
- [ ] PRD, Final Decisions file and screenshots attached.
- [ ] Global Rules loaded; Phase 0 reviewed.
- [ ] Each phase accepted before the next starts.
- [ ] PostgreSQL with Prisma; no MongoDB left.
- [ ] Files only in private Supabase buckets; signed links only.
- [ ] Live classes use YouTube Live; no LiveKit code left.
- [ ] Attendance finalised by the teacher; join records are only a starting point.
- [ ] No AI, no payment gateway in V1.
- [ ] Students are created by Admin; Student access is viewer-only.
- [ ] Payments are append-only with reversals.
- [ ] Real data and honest empty states everywhere.
- [ ] Production readiness backed by real test results.

**Principle: audit first, one phase at a time, verify every workflow, keep working code.**
