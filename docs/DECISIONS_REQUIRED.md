# CoachingOS — Decisions Required

Rule: nothing below has been decided unless it is marked **DECIDED**. Where options are listed for open items, they are possibilities, **not** choices. "Eng. suggestion" marks a purely technical default I can apply if you approve it. It is not a product decision.

**Blocks** = the earliest phase that cannot be finished without the answer.

---

## 0. DECIDED (product owner, 2026-11-18)

| ID | Topic | Decision |
|---|---|---|
| **D-01** | Login identifier | **DECIDED.** Everyone logs in with an **ID created by Admin + password**: Student ID (students), Teacher ID (teachers), a username (admins). Email and phone are **optional profile fields and are NOT used for login**. |
| **D-02** | Reset / activation | **DECIDED.** **No email provider in V1**, so there are no email reset or activation links. Admin creates the ID and the first password. Admin can **reset any student's or teacher's password by setting a new one**. Passwords are hashed, and nobody (including Admin) can view an existing password. The user **must change the password at first login**. A reset **revokes that user's active sessions**. Every reset is **audit-logged**. If the main admin loses their password, recovery is a **server-side command run by the developer**. |
| **D-03** | First admin | **DECIDED.** The developer creates the first admin before handover with a **one-time server command that refuses to run if an admin already exists**. The client changes the password at first login. |
| **D-04** | Sessions | **DECIDED.** Sessions last **7 days**. **One active session per user** for Students and Teachers. A new login **replaces** the old session. **Admin accounts are not limited.** |
| **D-06** | Phase 1 vs Phase 2 tests | **DECIDED.** "Teacher on an unassigned batch" and similar batch-based permission tests **move to Phase 2**. Phase 1 adds **no batch or enrolment tables**. Phase 1 tests cover **role-level access and own-record access only**. |
| **D-10** | Status model | **DECIDED.** Only Admin can block access. User statuses: **ACTIVE**, **INACTIVE** (Admin sets it; login blocked), **ARCHIVED**. **Pending fees never block login**; show only a warning/reminder. Ending an enrolment or batch does **not** block login, but content is shown only for **active enrolments**. Teacher accounts: Admin can deactivate or archive them, and their uploaded notes, classes and attendance records **always stay**. "Delete student" = **ARCHIVE** (login removed, hidden from normal lists; payment, attendance and result records kept). **Permanent deletion only if the student has no such records.** |
| **D-39** | Admins & Manager | **DECIDED (updated 2026-11-22 for Phase 6).** One main admin, created by the developer, with full access. An existing Admin **may create another Admin** with equal full access, and **the last active Admin can never be deleted or deactivated**. **NEW ROLE: `MANAGER`** (replaces earlier "no office-staff role" for Manager only): Admin creates Manager accounts (ID + password, forced password change, one active session, same status rules; more than one allowed). Manager has a small fees-only portal reusing Admin Fees screens. **Manager CAN:** view every student's fee account and upcoming/overdue lists; see student name, ID, course, batch, and phone; record payments; view and print receipts. **Manager CANNOT:** create/edit course fee plans, fee accounts, or instalments; reverse a payment; edit settings; manage users, batches, courses, classes, attendance, tests, or access any non-fee endpoint (`403 FORBIDDEN`). Teachers have NO access to fee data; students see only their own. |
| **D-26** | Queues | **DECIDED (partly).** Keep **only the fee-reminder queue**. Add a notification queue only if Phase 8 needs it. *(Socket.IO: decided in D-26b below.)* |
| **D-27** | Load testing | **DECIDED.** API-only load test with **about 300 students** + a **"Join class" burst** scenario. No video load test. |
| **D-29** | Palette | **DECIDED.** The **Global Rules palette** wins over the PRD §5.4 colours. |
| **D-42** | Slides | **DECIDED.** **Do not update the PPTX now.** |
| **C1–C6** | PRD conflicts | **DECIDED: approved as proposed** in `CURRENT_STATE_AUDIT.md` §4, with the notes above (C5 → D-27; C6 → D-29, D-26, D-42). |

Superseded by these decisions: the PRD's account activation invitation (Mod A), `POST /auth/forgot-password` and `POST /auth/reset-password` (§8.1), PRD student statuses SUSPENDED / COMPLETED / DROPPED **as login statuses** (they may survive as *enrolment* statuses; see D-11), and the `EMAIL_PROVIDER_*` env vars for V1.

### Decided 2026-11-18 (second round)
| ID | Decision |
|---|---|
| **D-43** | **DECIDED.** Passwords need at least 8 characters, are checked against a common-password blocklist, and the new password must differ from the one Admin set. |
| **D-44** | **DECIDED.** 7 days, counted **from login** (absolute). Refreshing does not extend it. |
| **D-45** | **DECIDED.** After an Admin reset, the user must change the password at next login. |
| **D-46** | **DECIDED (updated 2026-11-18).** **No account lockout.** Only the generous per-IP failed-login rate limit (shared institute WiFi and mobile networks put many students behind one IP) and the generic login error are kept. `failedLoginCount`, `lockedUntil`, `POST /admin/users/:id/unlock` and `USER_UNLOCKED` are removed. |
| **D-47** | **DECIDED.** Admin types the ID. It is unique across all roles and case-insensitive; allowed characters are `A–Z a–z 0–9 . _ -`, length 3–32. Only Admin can change it, and the change is audited. |
| **D-48** | **DECIDED.** An Admin may reset another Admin's password and deactivate or archive another Admin, all audited. The last-active-admin guard always applies. |
| **D-49** | **DECIDED.** ARCHIVED can be restored. The ID stays reserved and is never reused. |
| **D-50** | **DECIDED (updated 2026-11-19).** **NO permanent delete in Phase 2.** "Delete" means ARCHIVE. Permanent deletion is built after Phase 6 (when payment, attendance and result records exist to check against). Audit rows keep a snapshot of the actor's login ID. |
| **D-51** | **DECIDED.** The old device shows "Signed in elsewhere". |
| **D-26b** | **DECIDED.** **No Socket.IO in V1.** Live status and notifications use TanStack Query refetching/polling every 30–60 s. |
| **D-30** | **DECIDED.** **Navigation follows the three mockups.** PRD modules missing from the mockups go under the closest mockup menu item. **No new top-level items without asking.** Admin screens in Phase 2: Students, Teachers, Batches, Courses. |
| D-05 | **PENDING client answer.** Due before Phase 8. |

### Decided 2026-11-19 (Phase 2 decisions)
| ID | Decision |
|---|---|
| **D-08** | **DECIDED.** Each teacher has **ONE subject** on their profile (set by Admin). Admin assigns teachers to batches, when creating a batch and also later (add and remove teachers on an existing batch). A teacher can be in many batches; a batch can have many teachers. A teacher sees **only batches they are assigned to, and ALL students of those batches**. Removing a teacher from a batch never deletes their past notes, classes or attendance records. |
| **D-07** | **DECIDED.** A student's courses come from their batches (`Enrolment (ACTIVE) -> Batch -> BatchCourse -> Course`). Do **not** store courses directly on the student. |
| **D-09** | **DECIDED.** A student can hold **many active enrolments at once** (e.g. a normal batch and a Ranker Batch). Block only a **duplicate active enrolment in the SAME batch**. |
| **D-11** | **DECIDED.** **No batch capacity or seat limit.** Enrolment statuses: **ACTIVE, COMPLETED, DROPPED**. Moving a student between batches = Admin ends the old enrolment and creates a new one; keep **full history with date and reason**. |
| **D-33** | **DECIDED.** Ranker Batch is a normal batch with type **RANKER** (vs **NORMAL**). Admin decides its members manually. No automatic selection from marks in V1. |
| **D-19** | **DECIDED.** **Only Admin** creates, edits and archives courses and batches. Teachers cannot. |
| **D-18** | **DECIDED.** Phase 2 courses have: **title, subject, description, status**. **Subjects are a short list managed by Admin.** Chapters and topics are **NOT built now** (they belong to Phases 5 and 7). Do not invent them. |
| **D-37** | **DECIDED.** Archived students and teachers keep all data until Admin permanently removes them (permanent deletion is built after Phase 6, per D-50). |
| **D-40** | **DECIDED.** Students and teachers can change their own **password and phone**. Name, ID, subject and batches can **only be changed by Admin**. |
| **D-06** | **DECIDED.** The batch-based permission tests moved out of Phase 1 belong in Phase 2: teacher on an unassigned batch, student on another student's batch, teacher viewing a student not in their batches, and similar. |

### Decided 2026-11-19 (Phase 3 decisions)
| ID | Decision |
|---|---|
| **D-12** | **DECIDED.** Recorded lectures are **YouTube unlisted links**, like live classes. A teacher (or Admin) can add a recorded lecture after a live class or separately. **Store the 11-character video ID only**; validate that it is a YouTube link (`youtube.com` or `youtu.be`). Reject anything else. The embed player is built in Phase 4. |
| **D-13** | **DECIDED.** Classes have a **draft (`isPublished = false`) and a published (`isPublished = true`) state**. Students see **only published classes** of their active batches. |
| **D-17** | **DECIDED (class types for Phase 3).** Class types: **LIVE** (has a YouTube link) and **OFFLINE** (physical classroom, no link). Both have attendance later (Phase 5). |
| **D-21** | **DECIDED.** The **backend receives the file and validates it** (file type by real content / magic bytes, not the browser's label) before uploading to Supabase Storage. |
| **D-22** | **DECIDED (Phase 3 materials bucket).** One **PRIVATE Supabase bucket** named by `SUPABASE_BUCKET_MATERIALS`. The service-role key stays on the backend only. Postgres stores only the path and file details. |
| **D-23** | **DECIDED.** Allowed file types: **PDF, DOC/DOCX, PPT/PPTX, JPG, PNG**. Maximum size: **25 MB**. Students download only through a **signed link created by the backend after a permission check, valid for 5 minutes (300 seconds)**. |
| **D-24** | **DECIDED.** **No malware scanning in V1.** |
| **D-41** | **DECIDED.** **No version history in V1**: uploading a new file on an existing study material replaces the old one in Supabase + Postgres and is **audit-logged**. |
| **D-38** | **DECIDED.** Scheduling conflicts for a teacher or a batch are **blocked**. **Only Admin can override**, and must give a **reason**; the override is **audit-logged**. Teachers cannot override. |

### Phase 4 Decisions (Recorded 2026-11-20)
| ID | Decision |
|---|---|
| **D-14** | **DECIDED (Player).** Embed only through `youtube-nocookie.com` built from the stored 11-character video ID, **autoplay off** (`autoplay=0`). Show the player only to students of that batch with an **ACTIVE** enrolment, only for **published** classes, and only while the class status is `LIVE` or after the teacher has published the recording. Never show the raw YouTube link anywhere else. |
| **D-15** | **DECIDED (Join).** A student presses **"Join class"** and the backend saves **one join record per student per class** (`ClassJoin`, unique by `(classId, studentUserId)`; keeps the **FIRST** join time, repeat clicks do not create duplicates). The Join endpoint/button works **only while the class status is `LIVE`**. `OFFLINE` classes have no Join. Join records are evidence for Phase 5; they do not mark attendance. |
| **D-16** | **DECIDED (Class status for Phase 4).** Allowed transitions: `SCHEDULED → LIVE → COMPLETED`, or `SCHEDULED/LIVE → CANCELLED`. **No going backwards.** Only the assigned teacher or Admin can change status. Nothing changes automatically. Admin can end a class a teacher forgot to end, with a **mandatory reason that is audit-logged**. A class is shown as live **only if its status is `LIVE`**. |

### Phase 5A Decisions (Attendance & Batch Exam Track — Recorded 2026-11-20, Build Now)
| ID | Decision |
|---|---|
| **D-16b** | **DECIDED (Batch `examTrack`).** Add `examTrack` field to `Batch` with values `BOARDS`, `JEE`, `NEET` (default `BOARDS`). Only Admin sets it (on create and edit). Safe default migration for existing rows. |
| **D-16c** | **DECIDED (Attendance rules).** Taken **per `ClassSession`**. Statuses: `PRESENT`, `ABSENT`, `LATE`, `EXCUSED`. Assigned teacher (own batches) and Admin can mark; students see **only their own** attendance and a simple attendance percentage per batch. |
| **D-16d** | **DECIDED (LIVE pre-fill vs OFFLINE manual).** For `LIVE` classes, pre-fill the sheet from Phase 4 `ClassJoin` records (joined = `PRESENT`, others = `ABSENT`) as a **suggestion only** — nothing is saved until teacher/Admin reviews and saves. For `OFFLINE` classes, manual marking with **no pre-fill**. |
| **D-16e** | **DECIDED (Eligibility, uniqueness & corrections).** Only **ACTIVE** enrolments enrolled on or before the class date appear on the sheet (students enrolled later are excluded). Unique `(classId, studentUserId)`. Corrections after saving are allowed for teacher/Admin with a mandatory reason, preserving full history (who, when, previous/new status, reason) and audit-logged. |
| **D-16f** | **DECIDED (Attendance CSV export).** Server-side permission-scoped CSV export filtered by batch, class, and date range, escaping CSV formula injection (`=`, `+`, `-`, `@`). |

### Phase 5B Decisions (MCQ Tests & Quizzes — Recorded 2026-11-20, Built in Phase 5B)
| ID | Decision |
|---|---|
| **D-28a** | **DECIDED (Tests).** Created by teacher (assigned batches) or Admin (one batch per assessment; draft/published states; questions & marks locked once any attempt exists). Fixed start time and duration; window is `start` to `start + duration` (same end time for everyone; late start gets less time). Server time decides everything; starting early or submitting after deadline is refused. Whole-number marks, 4 options default, exactly 1 correct answer, auto-graded, autosave + resume of same attempt, lazy auto-submit on read/submit + idempotent BullMQ periodic sweep. |
| **D-28b** | **DECIDED (Negative marking & Quizzes).** Negative marking (whole-number marks per correct, whole-number marks deducted per wrong, unattempted = 0) is optional per assessment and **ONLY allowed when batch `examTrack` is `JEE` or `NEET`** (rejected for `BOARDS`). `QUIZ` = optional topic-wise MCQ practice (free-text topic label), open from publish until closed by teacher/Admin, optional duration, **ONLY for `JEE` or `NEET` batches** (rejected for `BOARDS`). Student sees own quiz result immediately after submit (marks & counts only, no answer key). |
| **D-28c** | **DECIDED (Attempts, Results & Question Images).** ONE attempt only; teacher/Admin can grant a re-attempt for a specific student with a required reason and new window (default 24 hours from grant; keeps old attempt, creates new one, audit-logged). TEST results are published manually by teacher/Admin (before publish student sees "result pending"). Teacher/Admin see scoped results sorted by marks (including `NOT ATTEMPTED` students) + formula-escaped CSV export. Student sees **ONLY own marks & counts** (total, correct, wrong, unattempted, negative deducted; never rank, topper list, other students' data, `correctOptionIndex`, or `isCorrect`). Optional question diagram/formula image: **JPG or PNG only**, real magic-byte check, **5 MB max default**, stored in private `SUPABASE_BUCKET_MATERIALS` under `assessments/` prefix, served via short-lived signed links during an active attempt only. |

### Phase 5C Decisions (Subjective Image-Answer Tests — Recorded 2026-11-20, Built in Phase 5C)
| ID | Decision |
|---|---|
| **D-28d** | **DECIDED (Subjective papers).** Created by teacher (assigned batches) or Admin for any batch (mainly `BOARDS`). Questions have prompt text, whole-number `maxMarks`, optional question image, `modelAnswer`, and `markingChecklist` (keywords/points). **`modelAnswer` and `markingChecklist` are visible ONLY to teachers and Admin — never in any student API response.** |
| **D-28e** | **DECIDED (Upload window, photo limits & manual grading).** Student uploads handwritten answer photos per question from `startAt` until `endAt + 15 minutes` (upload grace period; server time decides). Photos uploaded after `endAt` within grace are flagged `isLateUpload = true`; uploads after grace are refused. **Documented defaults:** up to **4 photos per question**, **JPG or PNG only** (real magic-byte check), **max 5 MB per image** on server; frontend resizes before upload (longest side ~1600 px, JPEG quality ~0.8). Student may replace/delete own photos until grace ends; attempt closes automatically when grace ends (idempotent sweep). One attempt only; re-attempt grant reuses 5B mechanism (mandatory reason, keeps old attempt, audit-logged). Manual grading one question at a time (student photos next to model answer & checklist), whole-number marks `0..maxMarks` + optional comment (audit-logged). Students with 0 photos are `NOT ATTEMPTED` (0 marks, no grading needed). Results publish manually ONLY when every submitted attempt is fully graded; student sees ONLY own per-question marks, total, and teacher comments (never model answer, checklist, rank, or others). **NO AI, NO OCR, NO automatic checking.** |
| **D-28f** | **DECIDED (Storage & 60-day / 120-day cleanup).** Answer photos stored in private `SUPABASE_BUCKET_MATERIALS` under `answer-sheets/` prefix. Student sees only own photos and teacher only assigned batches, via 5-minute signed links. 60 days after `resultsPublishedAt` (or **120 days after test `endAt` if results are never published**), an idempotent BullMQ cleanup job deletes answer photos from storage and marks `deletedAt` in DB (marks, comments, and records stay); failed deletions are retried. |

### Phase 6 Decisions (Fees, Manual Payments, Receipts, Reminders & Manager Role — Recorded 2026-11-22, Build Now)
| ID | Decision |
|---|---|
| **D-39b** | **DECIDED (`MANAGER` role).** Replaces "no office-staff role" in D-39 for Manager only. Admin creates Manager accounts (ID + password, forced password change at first login/reset, one active session, `ACTIVE`/`INACTIVE`/`ARCHIVED` status rules). Separate login and fees-only portal reusing Admin Fees screens. Manager CAN: view every student's fee account + due-in-7-days & overdue lists (with student name, ID, course, batch, phone), record payments, view/print receipts. Manager CANNOT: create/edit course fee plans, fee accounts, or instalments; reverse payments; edit settings; or call any non-fee endpoint (`403`). Admin can do everything Manager can plus all restricted actions. Teachers have zero access to fee data; students see only their own. |
| **D-31a** | **DECIDED (Course fee plan & student fee account).** Fees belong to a **COURSE**. Admin sets a fee plan per course: `totalFeePaise` (integer > 0), `instalmentCount` (monthly instalments >= 1), and `dueDayOfMonth` (`1..28`). Changing a course fee plan later does **not** alter existing fee accounts (snapshot). A `FeeAccount` links one student to one course (chosen by Admin with a start month `YYYY-MM`, suggesting courses from active non-Ranker enrolments). **Ranker Batch (`RANKER`) enrolments create NO fee.** **NO discount, NO scholarship, NO late fee, NO refund, NO payment gateway in V1.** Instalments are generated monthly from start month on `dueDayOfMonth` in equal integer paise parts, with **any leftover paise added to the first instalment**. Admin may edit an instalment's amount or due date, provided the sum of instalments always equals the account total (`totalFeePaise`), and the edit is audit-logged. **Outstanding balance is always computed on the server from the ledger (`total - payments + reversals`); never rely on a stored balance that can drift.** |
| **D-31b** | **DECIDED (Append-only payments, allocations, row lock, idempotency & reversals).** Admin or Manager records a payment against a fee account: `amountPaise` (> 0), method `CASH`, `UPI`, `BANK_TRANSFER`, or `CHEQUE`, `paymentDate` (not in the future in IST), optional `reference` and `note`, storing actor and role. Applied to the **oldest unpaid instalment first** with allocation rows (`FeePaymentAllocation`). Payment exceeding current outstanding balance is refused (`400`). Uses a DB transaction with a **row lock (`SELECT ... FOR UPDATE`) on the fee account** and a client/request **idempotency key** so double-clicks, retries, or simultaneous payments never create duplicates or wrong balances. **Posted payments are append-only (NEVER edited or deleted, enforced at DB trigger level too).** **Only Admin** can reverse a payment with a mandatory reason: creates a new reversal ledger entry, undoes allocations, keeps the receipt visible and marked `REVERSED`. Instalment status (`PAID`, `PARTIAL`, `DUE`, `OVERDUE`) is derived on the server (`OVERDUE` = due date has passed in `Asia/Kolkata` and instalment is not fully paid). |
| **D-31c / D-36** | **DECIDED (Sequential FY receipts & Admin Institute Settings).** One receipt per payment created in the same transaction. Receipt number is unique and sequential per financial year (April–March) in format `CP/2026-27/0001`, generated concurrency-safely without race gaps or duplicates. Printable receipt page (browser print / save as PDF) displays: institute name `Chemistry Point`, address `Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi`, phones `9336366995` and `8924078524`, receipt number, date, student name and ID, course, amount, method, reference, balance after payment, and who received it (plus GST number line **only** if Admin has entered one in settings; no tax claims). These institute details live in an **Admin-only Settings screen** with the exact defaults above. Students can view/print only their own receipts. |
| **D-25** | **DECIDED (Student fee view & in-app reminders).** Student sees own fee accounts (total, paid, outstanding, instalment schedule with next due date, payment history, receipts). **Reminders are IN-APP ONLY** (no SMS, WhatsApp, or email; never claim external delivery). Created by an **idempotent BullMQ job** from **5 days before** an unpaid instalment's due date, **on the due date**, and **every 7 days while overdue**. Pending/overdue fees **NEVER block login or access** (D-10). Admin and Manager see **Due in next 7 days** and **Overdue** lists with student, amount, due date, and phone. Every money/settings action is audit-logged. |

### Phase 7A Decisions (Ranker Batch Weekly Planner, Progress Tracking, Weekly Report, Candidates & Teacher Recommendations — Recorded 2026-11-24, Build Now)
| ID | Decision |
|---|---|
| **D-32a** | **DECIDED (Ranker-only weekly check-in, replaces earlier daily check-in for every student).** The planner is a **Ranker Batch (`RANKER`) feature ONLY**: only students with an `ACTIVE` enrolment in a `RANKER` batch can use it (`403 FORBIDDEN` for all other students, and the `Planner` menu item is hidden unless actively enrolled in a `RANKER` batch). Runs **WEEKLY** (Monday to Sunday in `Asia/Kolkata` IST). **One check-in per student per week** (`@@unique([studentUserId, weekStartDate])`, where `weekStartDate` is the Monday `YYYY-MM-DD` in IST). Fields: daily available study hours for Mon–Sun (`0..16` each; `0` = rest day); `1..30` student-typed topics (`name` max 100 chars, level `WEAK` / `OK` / `STRONG`, optional `note`; no master syllabus list in V1); optional `goalText` (max 500 chars); optional `nextTestDate`. User text is never rendered as HTML. When a student leaves the Ranker batch, they lose access to the planner (`403`), while their historical data is preserved and remains viewable by Admin. |
| **D-32b** | **DECIDED (Deterministic rules-based weekly plan generation & `docs/PLANNER.md`).** **No AI.** Same input always yields the exact same plan. Total weekly available minutes = sum of daily availability (`hours * 60`). Divided among topics by weight (`WEAK = 3`, `OK = 2`, `STRONG = 1`) in **15-minute units**, scheduled in blocks of **30 to 60 minutes** (`30`, `45`, `60`, with a `15` or `30` min tail only if a day's total budget is `< 30` min). **Never exceeds a day's available minutes** (`0` tasks on a `0`-hour rest day). Spreads each topic across different days with **at most 2 blocks of the same topic per day**, and places a short revision block for `STRONG` topics near the end of the week (last active days). Every task carries a deterministic `reasonText` (e.g. `"Marked weak: extra practice time"`, `"Marked OK: balanced practice"`, `"Marked strong: end-of-week revision"`). Algorithm documented in `docs/PLANNER.md`. |
| **D-32c** | **DECIDED (Task mutations, status history, live progress tracking & weekly report).** Student can mark a task `COMPLETED` or `SKIPPED` (or back to `PENDING`), edit its `durationMinutes` (in 15-min units, `15..240`) or `topicName`, and reschedule it to another day (`dayIndex` `0..6`) of the same week **without exceeding the 16-hour (`960` min) daily limit**. Every status change is recorded in `PlannerTaskHistory` with timestamp. **Teachers cannot edit a student's plan.** **Live progress tracking & weekly report** are calculated on the server from task records on request (no stored totals that can drift): today's tasks, planned vs completed minutes per day (`Mon..Sun`), per-topic planned minutes / completed minutes / skipped count / completion %, and overall weekly planned vs completed minutes & completion %. Past weeks stay viewable. No streaks, badges, or rankings. **Report visibility:** the student themself, teachers assigned to that student's Ranker batch, and Admin (`403` for other students, unassigned teachers, and Managers). |
| **D-33b** | **DECIDED (Ranker candidates & Teacher recommendations).** **Only Admin** enrols students in a Ranker batch via the existing enrolment flow. **Ranker candidates screen (staff only — Admin & Teacher):** lists students with their average percentage over **PUBLISHED** assessment results (`TEST` and `SUBJECTIVE` with `resultsPublished = true`, plus `QUIZ` submitted attempts; division-by-zero protected when `resultCount = 0` or `maxMarks = 0`) and `publishedResultCount`, sorted by average percentage descending, with optional `batchId` filter (Admin sees all; Teacher sees only students of their assigned batches; Students & Managers get `403`). **Teacher recommendation:** a teacher can recommend a student of their assigned batches for the Ranker Batch with a **REQUIRED note** (e.g. offline performance). Admin sees all recommendations (teacher, note, student's average score, status) and sets `APPROVED` or `DECLINED` with an optional decision note (`APPROVED` does not auto-enrol; Admin enrols via the existing batch enrolment flow). Teachers see the status of their own recommendations. Students and Managers never see recommendations (`403`). All recommendations and Admin decisions are audit-logged. |
| **D-30b** | **DECIDED (Phase 7A Navigation).** Do not add unauthorized top-level menu items. **Student:** `Planner` item in student navigation, visible **ONLY** to students with an active `RANKER` batch enrolment. **Admin:** under existing `Batches` / `Ranker Batch` screen. **Teacher:** under existing `My batches` / `My students` screen. |

### Phase 7B Decisions (Recorded 2026-11-24 for Phase 7B — Do NOT Build in 7A)
| ID | Decision |
|---|---|
| **D-34** | **DECIDED (Feedback form links — build in 7B).** Admin manages feedback form links (`title`, `url`, `isActive`). Only `https://` links to `forms.gle` or `docs.google.com/forms` are accepted. Active links are shown to **ALL students** (including Ranker students). Responses stay in Google Forms; CoachingOS stores no responses. |
| **D-26c** | **DECIDED (In-app notifications — build in 7B).** In-app only (polling every 30–60 s; no Socket.IO, SMS, email, or WhatsApp): student sees upcoming online (`LIVE`) classes, upcoming tests and quizzes, existing fee reminders, and **published `TEST` / `SUBJECTIVE` result notifications**. **The published-result notification text must NOT contain marks** (e.g. `"Your result for <test name> is published"`, with a link to the results page; `QUIZ` results need no notification since they show immediately after submit; visible only to students of that batch). Notification page, unread badge, and home screen widget. |


---

## A. New open questions raised by the decisions above (Phase 1)

| ID | Question | Why it matters | Options | Blocks |
|---|---|---|---|---|
| D-43 | **Password rules**: minimum length and complexity? Can the new password equal the one Admin set? | Admin sets passwords by hand and users choose their own at first login | e.g. (a) min 8 chars, no other rules; (b) min 8 with a letter + a digit; (c) min 10. Eng. suggestion: (a) or (b) + block the 1,000 most common passwords + must differ from the Admin-set password | **1** |
| D-44 | **"7 days" means what?** 7 days from login (absolute; log in again weekly), or 7 days since last use (sliding; stays logged in while used)? | Changes refresh-token expiry logic | (a) absolute; (b) sliding; (c) sliding with an absolute cap (e.g. 30 days) | **1** |
| D-45 | After an **Admin reset**, must the user change the password again at next login (same as first login)? | D-02 states the forced change for first login only | (a) yes, always; (b) no | **1** |
| D-46 | **Failed-login protection (DECIDED: no account lockout).** Only per-IP failed-login rate limiting + generic login error are kept | Prevents locking out students when someone else mistypes their ID | (c) no account lock, only generous IP rate limiting + generic login error | **DECIDED** |
| D-47 | **ID format rules**: does Admin type the Student/Teacher ID, or does the system generate it (e.g. `STU-0001`, `TCH-001`)? Case-insensitive? Allowed characters/length? Unique **across all roles** (so a Student ID can never equal a Teacher ID or admin username)? Can an ID be changed later? | Validation and uniqueness are built in Phase 1 | Eng. suggestion: Admin types it (or accepts a suggested next number); unique across all users; case-insensitive; `A–Z a–z 0–9 . _ -`, 3–32 chars; changeable only by Admin, audited | **1** |
| D-48 | Can an Admin **reset another Admin's password**, and **deactivate or archive another Admin** (while not the last active one)? | D-02 covers student/teacher resets only; D-39 implies other admins can be deactivated | (a) yes to both, audited; (b) only deactivate/archive; Admin passwords recovered via the server command only | **1** |
| D-49 | Is **ARCHIVED reversible** (Admin can restore to ACTIVE/INACTIVE), or final? Can an archived ID be reused by a new person? | Status transitions and ID uniqueness | (a) restorable, ID stays reserved; (b) final, ID stays reserved; (c) final, ID can be reused | **1** |
| D-50 | **Permanent deletion timing.** In Phase 1 no payment/attendance/result records exist yet. Do **audit-log entries** count as records that block permanent deletion? | Audit logs must be kept; deleting a user must not break them | Eng. suggestion: build permanent delete in **Phase 2** (when the record checks exist); audit rows keep a snapshot of the actor's ID/name so they stay valid. Phase 1 builds ARCHIVE only | 1 (scope), 2 |
| D-51 | When a second login replaces a session, should the **old device** show a message ("You were signed out because your account was signed in on another device")? | UX only | Eng. suggestion: yes | 1 (low) |

## B. Still open from Phase 0 (not blocking Phase 1 or Phase 2)

| ID | Question | Blocks |
|---|---|---|
| D-05 | **Production domains**: will the frontend and API share one parent domain? Needed for cookie/CSRF settings before deployment | 8 |
| ~~D-08~~ | ~~Teacher scope~~: **DECIDED** above (one subject per teacher; assigned to batches; sees assigned batches & all students in them) | none |
| ~~D-30~~ | ~~Navigation~~: **DECIDED** above (follow mockups; nest the remaining PRD modules; no new top-level items without asking) | none |
| ~~D-26b~~ | ~~Socket.IO~~: **DECIDED** above (no Socket.IO; polling) | none |

## C. Academic structure (Phase 2 — ALL DECIDED 2026-11-19)

| ID | Topic | Status |
|---|---|---|
| ~~D-07~~ | Student courses come from batches (`Batch -> BatchCourse -> Course`); not stored on student | **DECIDED** |
| ~~D-08~~ | Teacher has ONE subject; assigned to batches; sees assigned batches and all students of those batches | **DECIDED** |
| ~~D-09~~ | Student can hold many active enrolments at once; block only duplicate active enrolment in the SAME batch | **DECIDED** |
| ~~D-11~~ | No batch capacity/seat limit; enrolment statuses `ACTIVE`, `COMPLETED`, `DROPPED`; transfer = end old enrolment + create new one with date & reason | **DECIDED** |
| ~~D-18~~ | Phase 2 courses have title, subject, description, status; Subjects managed by Admin; no modules/chapters/topics in Phase 2 | **DECIDED** |
| ~~D-19~~ | Only Admin creates, edits and archives courses and batches | **DECIDED** |
| ~~D-33~~ | Ranker Batch is a normal batch with type `RANKER`; Admin manages members manually | **DECIDED** |
| ~~D-37~~ | Archived students/teachers keep all data; no permanent delete in Phase 2 (D-50) | **DECIDED** |
| ~~D-40~~ | Students and teachers can change own password and phone; name, ID, subject and batches changed by Admin only | **DECIDED** |

## D. Schedule, files, YouTube (Phases 3–4)

| ID | Question | Blocks |
|---|---|---|
| ~~D-12~~ | ~~Non-live recorded lectures~~: **DECIDED** above (YouTube unlisted links; store video ID only; validate `youtube.com`/`youtu.be`; embed built in Phase 4) | none |
| ~~D-13~~ | ~~Class publish state~~: **DECIDED** above (`isPublished`: draft vs published; students see only published classes of their active batches) | none |
| ~~D-14~~ | ~~Join window / Player~~: **DECIDED** above (`youtube-nocookie.com` embed from stored ID, autoplay off; active enrolment + published + `LIVE` or published recording only; never show raw link elsewhere) | none |
| ~~D-15~~ | ~~Repeat joins~~: **DECIDED** above (one `ClassJoin` record per student per class, unique by `(classId, studentUserId)`, keeps FIRST join time; works only while class status is `LIVE`; no Join for `OFFLINE`) | none |
| ~~D-16~~ | ~~Class status & Join → attendance pre-fill~~: **DECIDED** above (D-16, D-16b–D-16f) | none |
| ~~D-17~~ | ~~Class types~~: **DECIDED** above (`LIVE` and `OFFLINE`). *(YouTube channel live-streaming verification remains a Phase 4 operational check.)* | 4 (ops) |
| ~~D-21~~ | ~~Upload path~~: **DECIDED** above (backend receives file, validates real content, uploads to private Supabase bucket) | none |
| ~~D-22~~ | ~~Materials bucket~~: **DECIDED** above (`SUPABASE_BUCKET_MATERIALS`, private). *(Receipts storage vs on-demand print remains for Phase 6.)* | 6 (receipts) |
| ~~D-23~~ | ~~File limits~~: **DECIDED** above (PDF, DOC/DOCX, PPT/PPTX, JPG, PNG; max 25 MB; signed link valid for 5 minutes) | none |
| ~~D-24~~ | ~~Malware scanning~~: **DECIDED** above (no malware scanning in V1) | none |
| ~~D-38~~ | ~~Conflict override~~: **DECIDED** above (teacher/batch overlaps blocked; only Admin can override with mandatory reason, audited) | none |
| ~~D-41~~ | ~~Version tracking~~: **DECIDED** above (no version history in V1; replacing a file overwrites old object and is audit-logged) | none |

## E. Assessments (Phase 5)

| ID | Question | Blocks |
|---|---|---|
| ~~D-28~~ | ~~Assessments (5B MCQ/Quizzes & 5C Subjective)~~: **DECIDED** above (D-28a–D-28f) | none |

## F. Fees and reminders (Phase 6 — ALL DECIDED 2026-11-22)

| ID | Question | Blocks |
|---|---|---|
| ~~D-31~~ | ~~Fee policy~~: **DECIDED** above (D-31a, D-31b, D-31c) | none |
| ~~D-25~~ | ~~Reminder channels~~: **DECIDED** above (in-app only, 5 days before, on due date, every 7 days overdue, idempotent BullMQ job, never blocks login) | none |
| ~~D-36~~ | ~~Institute settings on receipt~~: **DECIDED** above (Admin-only settings screen with Chemistry Point Jhansi defaults + optional GSTIN) | none |

## G. Student experience (Phase 7 — ALL DECIDED 2026-11-24)

| ID | Question | Blocks |
|---|---|---|
| ~~D-32~~ | ~~Planner rules~~: **DECIDED** above (D-32a, D-32b, D-32c, D-33b: Ranker-only weekly planner, deterministic 15-min unit algorithm in `docs/PLANNER.md`, live progress & weekly report, Ranker candidates & teacher recommendations) | none |
| ~~D-34~~ | ~~Feedback & notifications~~: **DECIDED** above for Phase 7B (D-34 Google Forms links `forms.gle` / `docs.google.com/forms`, D-26c in-app notifications including published-result notification without marks) | none |

## H. Reports, settings, hosting (Phase 8)

| ID | Question | Blocks |
|---|---|---|
| D-35 | **Report definitions**: metrics and formulas for the Overview / Students / Attendance / Fees analytics; what "teacher activity" means | 8 |
| D-36 | **Settings page**: institute name/address/logo, receipt prefix, reminder intervals, file limits, academic year? | 6, 8 |
| D-20 | **Hosting**: Postgres host (Supabase Postgres? Neon? Render?), backend + worker host, frontend host, Redis provider (must allow `noeviction` for BullMQ) | 8 |
