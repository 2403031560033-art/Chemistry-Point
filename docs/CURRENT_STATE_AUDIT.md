# CoachingOS — Current State Audit (Phase 0)

**Date:** 2026-11-18
**Auditor:** Lead engineer (Antigravity)
**Folder audited:** `c:\Users\Lenovo\Desktop\cp final`

---

## 1. Repository state: NO APPLICATION CODE

The folder was listed in full, recursively, including hidden files (`Get-ChildItem -Recurse -Force`). It contains these seven files and nothing else:

| File | Type | Role |
|---|---|---|
| `CoachingOS_Final_Decisions_and_System_Flow.md` | Markdown | Final decisions. Overrides the PRD for the database, live classes and storage |
| `CoachingOS_Antigravity_Phase_Wise_Prompts_v2.md` | Markdown | Global Rules and the phase prompts (Phases 0–8) |
| `PRD and System Architecture & Technical Implementation Specification.txt` | Text (2,518 lines) | PRD v1.0, the product source of truth |
| `CoachingOS_UI_Mockups_and_System_Flow.pptx` | Slides (15) | UI direction, system flow, permissions, roadmap |
| `coachingos_admin_mockup (1).png` | Image | Admin overview mockup (also slide 4) |
| `coachingos_teacher_mockup.png` | Image | Teacher dashboard mockup (also slide 5) |
| `coachingos_student_mockup.png` | Image | Student mobile home mockup (also slide 6) |

Confirmed absent:
- No frontend or backend source, `package.json`, lockfile, Prisma schema, migrations, tests, CI, Dockerfile, `.env` or `.env.example`.
- No `.git` directory, so the folder is **not a git repository**.
- No MongoDB, LiveKit or S3 code. **No code migration is needed.** The migration work in Phase 0 step 6 applies to the **documents only** (see §4).

### Baseline results (Phase 0 step 2)
There is no app to run and there are no tests to run. **Baseline: N/A (no code).** The local toolchain was checked so later phases have a reference point:

| Tool | Result |
|---|---|
| `node --version` | v22.12.0 |
| `npm --version` | 10.9.0 |
| `git --version` | 2.52.0.windows.1 |
| `docker --version` | 28.3.2 (can run PostgreSQL and Redis locally) |
| `psql` | Not installed (use Docker instead) |
| `redis-server` | Not installed (use Docker instead) |
| `pnpm` | Not installed (npm workspaces are enough) |

---

## 2. PRD module status

There is no code, so every module is **NOT IMPLEMENTED**. The evidence in every case is the empty repository listing above. The "PRD conflict" column refers to §4.

| # | PRD module | PRD ref | Status | Conflicts with Final Decisions? | Phase |
|---|---|---|---|---|---|
| 1 | Authentication (login, tokens, reset, bootstrap, roles, rate limit) | Mod A, §8.1, §10 | NOT IMPLEMENTED | No (env/DB naming only) | 1 |
| 2 | Students | Mod B, §7.2, §8.2 | NOT IMPLEMENTED | Yes: schema is Mongo (C1) | 2 |
| 3 | Teachers | §3.2, §7.3 | NOT IMPLEMENTED | Yes: `assignedBatchIds` array (C1) | 2 |
| 4 | Courses (modules, chapters) | Mod C2, §7.6–7.7 | NOT IMPLEMENTED | Yes: schema is Mongo; thumbnail storage (C1, C3) | 2 |
| 5 | Batches | Mod C1, §7.4 | NOT IMPLEMENTED | Yes: schema is Mongo (C1) | 2 |
| 6 | Enrolments | §7.5 | NOT IMPLEMENTED | Yes: schema is Mongo (C1) | 2 |
| 7 | Schedules (classes) | Mod D, §7.8 | NOT IMPLEMENTED | Yes: `liveKitRoomName` field (C2) | 3 |
| 8 | Live classes | Mod E, §8.3–8.6 | NOT IMPLEMENTED | **Yes: whole module (C2)** | 4 |
| 9 | Recordings / recorded lectures | Mod E5, Mod F, §7.9, §7.23, §11 | NOT IMPLEMENTED | **Yes: whole pipeline (C4)** | 3–4 |
| 10 | Notes and study material | Mod F, §7.10, §8.5 | NOT IMPLEMENTED | Yes: S3 presign flow (C3) | 3 |
| 11 | Attendance with CSV export | Mod G, §7.11 | NOT IMPLEMENTED | Yes: embedded `correctionHistory` (C1); live attendance source (C2) | 5 |
| 12 | Tests and quizzes | Mod H, §7.12–7.14 | NOT IMPLEMENTED | Yes: schema is Mongo (C1) | 5 |
| 13 | Results | Mod H | NOT IMPLEMENTED | No | 5 |
| 14 | Fees (plans, accounts, instalments) | Mod I, §7.15–7.17 | NOT IMPLEMENTED | Yes: embedded instalments (C1) | 6 |
| 15 | Manual payments (ledger, reversals) | Mod I, §7.18 | NOT IMPLEMENTED | Yes: needs Postgres transactions, not Mongo (C1) | 6 |
| 16 | Receipts | Mod I | NOT IMPLEMENTED | Possible: receipt files in Supabase? (C3, D-list) | 6 |
| 17 | Reminders (BullMQ) | Mod I, §7.19, §11 | NOT IMPLEMENTED | No | 6 |
| 18 | Ranker Batch | Mod K | NOT IMPLEMENTED | Recording access (C4) | 7 |
| 19 | Feedback (Google Forms) | Mod L, §7.22 | NOT IMPLEMENTED | No | 7 |
| 20 | Daily check-in | Mod J, §7.20 | NOT IMPLEMENTED | Topic arrays (C1) | 7 |
| 21 | Study planner (rules-based) | Mod J, §7.21 | NOT IMPLEMENTED | No (PRD's V2 AI plan is out of scope) | 7 |
| 22 | Notifications | Mod M, §7.24 | NOT IMPLEMENTED | "Live class started" event now comes from teacher action (C2) | 8 (+ in-app pieces earlier) |
| 23 | Reports and analytics | §8.2, §11 | NOT IMPLEMENTED | No | 8 |
| 24 | Audit logs | §7.25 | NOT IMPLEMENTED | `before/after` becomes JSONB (C1) | 1 onward |
| 25 | Settings | §5.3 | NOT IMPLEMENTED | Not specified in the PRD (see DECISIONS_REQUIRED) | Not set |

### Portal audit (Phase 0 step 5)
| Portal | Code | Design reference |
|---|---|---|
| Admin | None | Admin mockup: sidebar with 15 items, 4 KPI cards, Today's classes, Fee collection, Recent activity, Quick actions. Purple styling, which must be replaced |
| Teacher | None | Teacher mockup: sidebar with 14 items, 4 KPI cards, Today's schedule, Quick actions (includes **"Upload lecture"**, see D-12), Recent uploads, My batches |
| Student | None | Student mockup: mobile layout with Tomorrow's class, 6 quick-access tiles, a 4-question check-in preview, and bottom nav (Home / Schedule / Courses / Planner / Profile) |

The mockups' sidebar items do **not** fully match PRD §5 navigation. Admin is missing Subjects, Live Classes, Lectures, Study Materials, Payments, Notifications and Audit Logs, and has "Classes" where the PRD has "Class Schedule". This is tracked in DECISIONS_REQUIRED D-30.

### Authentication audit
There is no code, so nothing can be verified: login, tokens, reset, bootstrap, role checks and rate limiting are all **NOT IMPLEMENTED**. The requirements are in PRD Mod A, §8.1 and §10, and Phase 1 of the plan covers them.

---

## 3. Mockup and slide review

- All three PNGs and the PPTX use **purple/lavender** styling. Global Rules say to keep the layout and replace the colours with the brown/beige/blue tokens.
- The mockups correctly show **honest empty states**, e.g. "No classes scheduled for today" and "No payment data yet". Keep this pattern.
- The PPTX embeds the same three PNGs (byte sizes match). Slides 2, 7, 8, 12, 13 and 14 still describe **LiveKit, Egress, MongoDB and load tests**, and slide 1 describes a "deep purple" design. **These slides are outdated** and must be updated (see §4).

---

## 4. Conflicts between the PRD and the Final Decisions

> **Status 2026-11-18:** C1–C6 were **approved as proposed** by the product owner. C5: ~300-student API load test + Join-class burst. C6: Global Rules palette wins; fee-reminder queue only; slides not updated now. See DECISIONS_REQUIRED §0.

Each item below lists where the conflict appears and what must change in the PRD.

### C1. Database: MongoDB + Mongoose → PostgreSQL + Prisma
**Appears in:** §6.2 diagram (`MongoDB`), §6.4, §6.5 (MongoDB Atlas), §7 header ("Use MongoDB with Mongoose", "ObjectId references"), all §7.x schemas (`_id: ObjectId`, array references), §10 ("MongoDB query sanitization", "NoSQL injection"), §12 ("Avoid unbounded MongoDB queries"), §14 (`MONGODB_URI`), §16 (dev and prod), PPTX slide 12.

**Required PRD changes:**
1. §6.4/§6.5/§16: replace MongoDB/Mongoose/Atlas with PostgreSQL + Prisma. Name a managed Postgres host (open item D-20).
2. §7 header: "PostgreSQL with Prisma. UUID (or cuid) primary keys, foreign keys with explicit `onDelete` rules, `createdAt`/`updatedAt` on every table. Migrations are committed to version control."
3. Replace array-of-reference fields with join tables:
   - `teachers.assignedBatchIds` and `batches.teacherIds` → `BatchTeacher`
   - `batches.courseIds` and `courses.batchIds` → `BatchCourse`
   - `courses.teacherIds` → `CourseTeacher` (or derive from BatchTeacher; see D-08)
   - `students.courseIds` → derive from enrolment, or `StudentCourse` (see D-07)
   - `lectures.batchIds`, `studyMaterials.batchIds`, `assessments.batchIds`, `feedbackForms.targetBatchIds` → `*Batch` join tables
   - `assessments.questionIds` → `Question.assessmentId` FK (already exists in §7.13)
   - `dailyCheckIns.*Topics`, `pendingLectureIds`, `upcomingTestIds` → `CheckInTopic` (with a `kind` enum), `CheckInLecture`, `CheckInAssessment`
4. Embedded documents become tables: `feePlans.installments` → `FeePlanInstallment`; `attendance.correctionHistory` → `AttendanceCorrection`; `assessmentAttempts.answers` → `AttemptAnswer`; `questions.options` → `QuestionOption` (or JSONB, an engineering choice).
5. `students.currentBatchId` must be removed or made a derived value. Active enrolment is the source of truth, enforced with a partial unique index (see D-09 on multiple active enrolments).
6. `auditLogs.before/after` → JSONB columns. Append-only: the app DB role has no UPDATE/DELETE rights on the audit table, or a trigger enforces it.
7. §7.1 indexes: unique normalised email → `citext` or a lower-cased unique index.
8. §7.18 money: `amountPaise` becomes `Int`, or `BigInt` if totals can exceed about ₹2.1 crore (`Int` max is 2,147,483,647 paise ≈ ₹2.14 crore). Use `BigInt` for aggregates. Posting a payment runs in a single DB transaction with a unique `idempotencyKey` and a unique `receiptNumber`.
9. §10: replace "MongoDB query sanitization / NoSQL injection" with "parameterised queries only via Prisma; no `$queryRawUnsafe`; mass-assignment protection via explicit Zod DTOs".
10. §12: "Avoid unbounded queries; every list endpoint paginated (`take` capped)."
11. §14: `MONGODB_URI` → `DATABASE_URL` (+ `DIRECT_URL` if a pooler is used).
12. PPTX slide 12: "MongoDB collections" → "PostgreSQL tables".

**Migration risk:** **Low.** There is no code and no data, so this is a documentation and design change only. The real risk is **schema design**: the Mongo-style arrays must become proper relations from the start. Late changes to relations are costly.

### C2. Live classes: LiveKit / WebRTC / SFU → YouTube Live (unlisted) + embedded player
**Appears in:** §1.3 (100 concurrent viewers), §2.1 ("Live lectures using LiveKit"), §3.2 ("Start and end live lectures"; the meaning changes), **Module E in full (E1–E6)**, §6.2 (LiveKit node, `J --> M`), §6.3 (LiveKit React Components), §6.5/§16 (LiveKit Cloud), §7.8 (`liveKitRoomName`), §8.3 (`/teacher/classes/:id/livekit-token`), §8.4 (`/student/classes/:id/livekit-token`), §8.6 (LiveKit webhooks), §9 ("Start live class / Join"; the semantics change), §10 (LiveKit room authorization), §12 (LiveKit SFU capacity), §14 (`LIVEKIT_*`), §15 (invalid LiveKit token test, duplicate webhook), §17 Sprint 4, §18 ("No live lecture should be considered operational until … token authorization and recording workflows…"), §19 ("Start live classes", "Record lectures"), PPTX slides 2, 7, 8, 13, 14.

**Required PRD changes:**
1. Rewrite Module E: the teacher creates an unlisted live stream on the client's YouTube channel and pastes the link into the class. The backend validates the link (`youtube.com` / `youtu.be` only), extracts the **video ID**, and stores only the ID. The frontend renders a `youtube-nocookie.com/embed/{id}` iframe built from the stored ID.
2. Class states: the teacher manually sets SCHEDULED → LIVE → COMPLETED. The platform never infers "live" on its own.
3. Join: `POST /student/classes/:id/join` creates a `ClassJoin` record (unique per student + class; see D-15 for repeat joins). Authorisation checks role, active enrolment in the batch, published class, account status and the join window (D-14).
4. §7.8: drop `liveKitRoomName`. Add `youtubeVideoId` (nullable), plus `isPublished` if classes have a publish state (D-13).
5. Remove §8.6 webhooks and both `livekit-token` endpoints. Add `POST /teacher/classes/:id/start`, `/end` (status only), `PATCH /teacher/classes/:id/live-link`, `POST /student/classes/:id/join`.
6. §6.3: remove LiveKit React Components.
7. §10: replace "LiveKit room authorization" with "YouTube ID validation, embed allowlist (CSP `frame-src https://www.youtube-nocookie.com`), class/batch authorisation before returning the video ID".
8. E6 capacity planning: delete. YouTube carries the video.
9. §18/§19: replace with "Teacher can set a YouTube link and mark live/ended; eligible students can join from the platform; join records saved; recordings visible to the right batch".
10. Add a "Known limits" section: shareable unlisted links, ads/suggested videos, no watch telemetry, no hand-raise.
11. §3.2 teacher controls (camera, mic, screen share, participant count) are removed. They happen in YouTube Studio, outside the platform.

**Migration risk:** **Low (no code).** The **product risk is medium**. The client loses access control over the video itself (an unlisted link can be shared) and attendance accuracy, so the client must accept the limits in Final Decisions §4. There is also operational risk: the client's channel must have live streaming enabled and verified, embedding must be allowed, and teachers need access to the channel (D-17).

### C3. File storage: private S3-compatible → Supabase Storage (private buckets)
**Appears in:** §6.2 (`S3 Object Storage`), §6.5/§16 (S3-compatible), §14 (`S3_*`), Module F ("presigned multipart uploads"), §8.5 (`/uploads/presign`, `/uploads/complete`, `/files/:id/access`), §10 file security (still valid in principle), §7.6 `thumbnail: storage-key`.

**Required PRD changes:**
1. §6.5/§16: "Supabase Storage, private buckets only".
2. §14: `S3_*` → `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (backend only; never `VITE_`-prefixed), `SUPABASE_BUCKET_MATERIALS`, `SUPABASE_BUCKET_RECEIPTS` (bucket list: D-22).
3. §8.5: upload flow. **Either** the backend receives multipart uploads, checks magic bytes, then puts the file in Supabase, **or** the backend issues `createSignedUploadUrl` and verifies the object after upload. Global Rules require "validate real content", which favours the backend-proxy option for notes-size files (D-21).
4. `/files/:id/access` → backend checks permission, then returns `createSignedUrl(path, shortTTL)` (TTL: D-23).
5. Postgres keeps `bucket`, `path`, `originalName`, `mimeType`, `sizeBytes`, `sha256` (optional), `uploadedById`, `visibility`, `deletedAt`, `version`.
6. Remove "presigned multipart uploads for large videos". No video files are stored (C4).
7. §10 "Malware scanning where available": Supabase has no built-in scanning. A decision is needed (D-24).

**Migration risk:** **Low (no code).** The design risk is accidentally making a bucket public or exposing the service-role key. Mitigations: bucket privacy is checked in Phase 3 tests, and a build-time check confirms that no `SUPABASE_SERVICE_ROLE_KEY` reaches the frontend bundle.

### C4. Recordings: LiveKit Egress + private object storage → the same YouTube video
**Appears in:** §1.3 ("Recorded lecture availability within 15 minutes after recording processing"), §2.1 ("Lecture recording and playback"), E2 steps 10–12, **E5 recording pipeline in full** (RECORDING / PROCESSING / AVAILABLE / *_FAILED states, storage key, file size), §7.9 `lectures.storageKey`/`processingStatus`/`sourceType: UPLOAD`, §7.23 `liveRecordings` (egressId, storageKey), §11 `recording-processing-queue` and recording worker, §12 ("Recording failure detection"), §15 ("Unauthorized recording access"; still valid, but now means the video ID is not revealed), §17 Sprint 3 ("Recorded lecture playback", "Lecture upload") and Sprint 4, §19 ("Record lectures", "Recording tested"), Module F "Recorded lectures – Video file", PPTX slides 2, 8, 14.

**Required PRD changes:**
1. Delete E5, §7.23, the recording queue and the recording worker.
2. Replace them with a `RecordedLecture` table: `id`, `classId?` (nullable for standalone lectures), `courseId`, `moduleId?`, `chapterId?`, `title`, `description`, `youtubeVideoId`, `durationSeconds?` (entered manually; there is no API to read it), `isPublished`, `publishedAt`, `publishedById`, plus a batch join table.
3. Publication: the teacher (assigned scope) or admin publishes. Students see it only with an active enrolment in a linked batch, plus the Ranker check if applicable.
4. §1.3 metric: remove "within 15 minutes after processing". YouTube processes the recording, and availability depends on the teacher publishing it.
5. Module F "Recorded lectures – video file upload" **conflicts** with "We do not store video files". A decision is needed: are non-live recorded lectures also YouTube links? (D-12)
6. Do not show a "processing" state the platform cannot verify. Honest states are: not published / published.

**Migration risk:** **Low (no code).** The product risk is that a teacher publishes the wrong link, or YouTube is still processing the replay when the link is published. The UI must show only what the platform knows.

### C5. Load testing: 100 live viewers → API-only load test (~300 students)
**Appears in:** §1.3 ("Concurrent live viewers: 100 per class"), E6 ("Conduct load testing with 100 concurrent viewers", "Test recording while 100 viewers…"), §12 (LiveKit SFU capacity planning), §15 Load testing ("100 viewers joining a LiveKit room", "Recording active during 100 concurrent viewers", "LiveKit-specific load testing tools"), §17 Sprint 8 ("100-viewer video testing"), §19 ("100-viewer test passed", "Recording tested").

**Required PRD changes:**
1. Remove all video/viewer/recording load-test items and the 100-viewer success metric.
2. Keep k6 HTTP tests. Per Phase 8 the scenario is "~300 students logging in and browsing". Add one scenario of ~100 to 300 students pressing **Join class** within 1–2 minutes, which is a burst write on the `ClassJoin` table. Also keep "concurrent quiz submissions" and "bulk notification/reminder processing".
3. Confirm the numbers (D-27). PRD §15 says 100 simultaneous dashboard requests, but Phase 8 says about 300 students.

**Migration risk:** **None (no code).** The only risk is skipping the join-burst scenario.

### C6. Other knock-on edits (no overriding decision; tracked as decisions)
- **Design palette:** PRD §5.4 uses Surface `#FFFFFF`, main text `#29221F` and muted `#786E67`. Global Rules use soft white `#FFFCF7`, deep text `#24150F`, secondary `#80695B` and pale blue `#DCEEFF`. I plan to follow the Global Rules, because you set them as standing rules. Please confirm (D-29).
- **Queues (§11):** the Final Decisions name only fee reminders. The `notification-queue`, `report-export-queue` and `assessment-scheduling-queue` are not confirmed (D-26).
- **Repository layout (§13):** PRD uses `client/ server/ shared/`. You asked for `frontend/ backend/ prisma/ docs/`. I plan to follow your request (IMPLEMENTATION_PLAN §2).
