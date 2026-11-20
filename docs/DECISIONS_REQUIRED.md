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
| **D-39** | Admins | **DECIDED.** One main admin, created by the developer, with full access. **No office-staff role in V1.** An existing Admin **may create another Admin** with equal full access. **The last active Admin can never be deleted or deactivated.** |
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
| **D-16** | **DECIDED (Class status for Phase 4).** Allowed transitions: `SCHEDULED → LIVE → COMPLETED`, or `SCHEDULED/LIVE → CANCELLED`. **No going backwards.** Only the assigned teacher or Admin can change status. Nothing changes automatically. Admin can end a class a teacher forgot to end, with a **mandatory reason that is audit-logged**. A class is shown as live **only if its status is `LIVE`**. *(Join → attendance pre-fill rules remain for Phase 5.)* |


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
| D-16 | **Class status (Phase 4 DECIDED above)**; **Join → attendance pre-fill (Phase 5)**: joined = PRESENT? A LATE threshold? Not joined = ABSENT or blank? How is attendance taken for OFFLINE classes? | 5 |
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
| D-28 | Negative marking at assessment level **and** per question: which wins? What is the difference between TEST and QUIZ? Partial marks for multiple-select? Results visible on publish, at `resultReleaseAt`, or both? Correct answers shown after release? Any rank/percentile? Auto-submit when time runs out? | 5 |

## F. Fees and reminders (Phase 6)

| ID | Question | Blocks |
|---|---|---|
| D-31 | **Fee policy**: discounts/scholarships (amount or %, who approves); late fee; meaning of WAIVED and who can waive; REFUND / ADJUSTMENT types in V1; overpayment allowed (credit forward)?; definition of OVERDUE (grace days?); receipt number format; institute details on the receipt (GSTIN or none); who may reverse a payment; fee account per student or per enrolment; default reminder intervals | 6 |
| D-25 | **Reminder channels**: with no email provider (D-02), are V1 reminders **in-app only**? Any SMS/WhatsApp in V1? Student, guardian or both? Where does the "pending fees" warning appear (D-10): on login, on the dashboard, or both? | 6 |

## G. Student experience (Phase 7)

| ID | Question | Blocks |
|---|---|---|
| D-32 | **Planner rules**: priority order/weights; min/max task length; effect of repeatedly skipped tasks; weekly summary contents; how test results feed in; can a check-in be edited; daily cut-off (midnight IST?) | 7 |
| D-34 | Teachers can "view permitted student feedback", but there is no Google Forms response sync. What, if anything, do teachers see? | 7 |

## H. Reports, settings, hosting (Phase 8)

| ID | Question | Blocks |
|---|---|---|
| D-35 | **Report definitions**: metrics and formulas for the Overview / Students / Attendance / Fees analytics; what "teacher activity" means | 8 |
| D-36 | **Settings page**: institute name/address/logo, receipt prefix, reminder intervals, file limits, academic year? | 6, 8 |
| D-20 | **Hosting**: Postgres host (Supabase Postgres? Neon? Render?), backend + worker host, frontend host, Redis provider (must allow `noeviction` for BullMQ) | 8 |
