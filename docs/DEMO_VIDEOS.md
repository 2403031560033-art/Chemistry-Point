# CoachingOS — Automated Demo Video Recording Guide (`docs/DEMO_VIDEOS.md`)

This guide explains how to record, re-record, reset, and add voiceovers to the five **CoachingOS** walkthrough chapter videos for **Chemistry Point, Jhansi**.

> [!CAUTION]
> **LOCAL-ONLY & NON-PRODUCTION SAFETY GUARDRAILS (`frontend/demo/demo-safety.ts`):**
> Both `npm run demo:reset` and `npm run demo:record` enforce all of the following checks before touching the database:
> 1. **`DEMO_DATABASE_URL` host must be `localhost` or `127.0.0.1`** (`DEMO_REFUSED_NON_LOCAL_HOST`).
> 2. **Database name must be a local `demo`, `dev`, or `e2e` name** (e.g. `coachingos_e2e`, `coachingos_dev`, `coachingos_demo`; any name containing `prod` or lacking `demo`/`dev`/`e2e` is refused with `DEMO_REFUSED_INVALID_DB_NAME`).
> 3. **`APP_ENV` must not be `production`** (`DEMO_REFUSED_IN_PRODUCTION`).
> 4. **`ALLOW_DEMO_RESET=true` must be explicitly set** (`DEMO_REFUSED_MISSING_ALLOW_FLAG`).
> 5. **`npm run demo:record` also verifies that the demo seed sentinel accounts (`DEMO-ADMIN`, `DEMO-MGR-01`, `DEMO-TCH-101`, `DEMO-STU-1001`) already exist** (`DEMO_RECORD_MISSING_DEMO_SEED`).
> 6. **`DEMO_PASSWORD`:** Demo accounts read their password from `DEMO_PASSWORD`. The default `Demo#Pass99` is allowed **only** on a local database (`localhost` / `127.0.0.1`); a staging or non-local database requires a custom `DEMO_PASSWORD` different from `Demo#Pass99`.

---

## 1. Chapters & Output Files

Running `ALLOW_DEMO_RESET=true npm run demo:record` writes five `.webm` chapter videos into `demo-videos/` and step-by-step `.png` screenshots into `demo-videos/screenshots/` (both git-ignored). Each chapter ends **5 seconds after its last real UI action** (no idle cursor movement or filler loops):

| Chapter | Output Video File | Resolution | What It Shows |
|---|---|---|---|
| **Chapter 1** | `demo-videos/01-admin-setup-and-enrolment.webm` | `1280 × 720` | Admin signs in (`DEMO-ADMIN`), creates a Subject (`Physical Chemistry`), creates a Course (`JEE Advanced Electrochemistry & Kinetics`) with its Fee Plan (`₹15,000`, `3` instalments), creates a Batch (`JEE Advanced Morning Batch`, `JEE` exam track), creates a Teacher (`CH1-TCH-201`), creates a Student (`CH1-STU-2001`), and enrols the student in the batch. |
| **Chapter 2** | `demo-videos/02-teacher-live-class-attendance-and-test.webm` | `1280 × 720` | Teacher signs in (`DEMO-TCH-101`), schedules a live class (`Electrochemistry — Faraday Laws Live Session`) with an unlisted YouTube link, publishes it, clicks `"Go Live"`, takes attendance (showing the pre-filled `PRESENT` suggestion from the student's live class join record), and creates & publishes an MCQ test (`Electrochemistry MCQ Practice Test`). |
| **Chapter 3** | `demo-videos/03-student-mobile-learning-journey.webm` | `390 × 844` (mobile touch) | Student signs in (`DEMO-STU-1001`, `Ananya Singh`) on a phone screen, opens `Schedule`, joins the live class (`youtube-nocookie.com` player), takes and submits the MCQ test, opens the notification bell in the header, and opens `Fees & Receipts` showing the in-app fee reminder. |
| **Chapter 4** | `demo-videos/04-manager-payments-receipt-and-admin-reversal.webm` | `1280 × 720` | Manager signs in (`DEMO-MGR-01`), records a `CASH` payment (`₹5,000`) and a `UPI` payment (`₹5,000`), opens and print-previews the sequential FY receipt (`CP/2026-27/...` with black institute logo), then Admin signs in and reverses one payment with a mandatory reason (`REVERSED`). |
| **Chapter 5** | `demo-videos/05-admin-reports-feedback-and-ranker-planner.webm` | `1280 × 720` | Admin signs in (`DEMO-ADMIN`), opens `Reports` (`Fee Collection`, `Attendance`, `Tests & Results`, and `People`), adds a Google Forms link under `Feedback Forms`, and opens `Batches` to show `Ranker Candidates`, approve a teacher recommendation, and view Ranker student `Ananya Singh`'s Weekly Study Planner Report. |

---

## 2. What Is Created Through the UI vs. What Is Pre-Loaded by SQL (Transparency Note)

Any step in the video whose data was pre-loaded by `seed:demo` or chapter setup SQL displays an amber **`Demo data pre-loaded`** tag in the bottom caption banner. In Chapters 2 and 3, the caption banner and embedded player frame also display a **`Stand-in YouTube picture`** note explaining that the player shows a local stand-in preview picture rather than a live YouTube stream.

| Chapter | Created Live Through the Real Browser UI | Pre-Loaded by `seed:demo` or Chapter SQL (`Demo data pre-loaded`) |
|---|---|---|
| **Chapter 1** | • Subject `Physical Chemistry`<br>• Course `JEE Advanced Electrochemistry & Kinetics`<br>• Course Fee Plan (`₹15,000`, `3` monthly instalments, due day `10`)<br>• Batch `JEE Advanced Morning Batch` (`CH1-JEE-27`, `JEE` exam track)<br>• Teacher `Dr. Arvind Kulkarni` (`CH1-TCH-201`)<br>• Student `Vikramaditya Rao` (`CH1-STU-2001`) and batch enrolment | • Demo Admin account `DEMO-ADMIN` and baseline `InstituteSettings` from `seed:demo` |
| **Chapter 2** | • Live Class `Electrochemistry — Faraday Laws Live Session` (scheduled with YouTube link, published to students, and transitioned `SCHEDULED → LIVE`)<br>• Finalised class attendance sheet (`Save attendance`)<br>• MCQ Test `Electrochemistry MCQ Practice Test` with 2 MCQ questions, published to students | • Demo Teacher `DEMO-TCH-101`, batch `DEMO-JEE-12A`, and student `DEMO-STU-1001` from `seed:demo`<br>• One `ClassJoin` row for `DEMO-STU-1001` inserted via SQL when the class goes `LIVE` so the Teacher attendance sheet demonstrates the pre-filled `PRESENT` join suggestion<br>• *(YouTube player is a stand-in picture, not a live YouTube stream)* |
| **Chapter 3** | • Student mobile sign-in (`390 × 844`, touch)<br>• Clicking `"Join class"` on the live class (creates real `ClassJoin` via `POST /api/v1/student/classes/:id/join` and opens embedded player)<br>• Starting, answering (with autosave), and submitting `Electrochemistry MCQ Practice Test`<br>• Opening the header notification bell and clicking `"Mark read"`<br>• Navigating to `Fees & Receipts` | • Demo Student `DEMO-STU-1001` (`Ananya Singh`), live class, and open MCQ test (ensured by SQL if Chapter 3 is recorded standalone)<br>• `FeeAccount` (`₹15,000`, `3 × ₹5,000` instalments), `FeeReminder`, and 3 unread `Notification` rows pre-loaded by SQL<br>• *(YouTube player is a stand-in picture, not a live YouTube stream)* |
| **Chapter 4** | • Manager (`DEMO-MGR-01`) recording a `₹5,000.00` `CASH` payment and a `₹5,000.00` `UPI` payment (`POST /api/v1/fees/accounts/:id/payments`)<br>• Opening and triggering `Print / Save PDF` preview on the generated `CP/2026-27/...` receipt<br>• Admin (`DEMO-ADMIN`) reversing the UPI payment with a mandatory reason (`POST /api/v1/admin/fees/payments/:id/reverse`) | • Demo Manager `DEMO-MGR-01` and Admin `DEMO-ADMIN` from `seed:demo`<br>• Clean `₹15,000` `FeeAccount` (`3 × ₹5,000` unpaid instalments) for `DEMO-STU-1001` pre-loaded by SQL before Manager signs in |
| **Chapter 5** | • Admin browsing live `Fee Collection`, `Attendance`, `Tests & Results`, and `People` report tabs<br>• Creating Google Forms link `End-of-Module Student Feedback Form` (`https://forms.gle/ChemPointModuleFeedback2026`)<br>• Approving the pending Ranker Batch recommendation for `Rohan Mishra`<br>• Opening Ranker student `Ananya Singh`'s Weekly Study Planner Report modal | • Closed benchmark test & graded attempt (`20 / 20`, `100%`) for `DEMO-STU-1001`<br>• Pending teacher `RankerRecommendation` for `DEMO-STU-1002` (`Rohan Mishra`)<br>• `RankerWeeklyCheckIn`, `RankerCheckInTopic`, and `RankerPlanTask` rows for `DEMO-STU-1001` pre-loaded by SQL |

---

## 3. How to Reset the Demo Data First

Before recording for the first time (or whenever you want a clean demo seed database), run:

```bash
ALLOW_DEMO_RESET=true npm run demo:reset
```

---

## 4. How to Record All Five Chapters

To run the complete end-to-end pipeline in **one command** (`demo:reset` → `seed:demo` → Chapters 1 to 5 in order, so Chapter 3 sees the exact live class and MCQ test that Chapter 2 created through the UI):

```bash
ALLOW_DEMO_RESET=true npm run demo:record:all
```

*(If `demo:reset` was already run, you can also invoke `ALLOW_DEMO_RESET=true npm run demo:record` directly.)*

Each chapter video starts with a **3-second title card** showing the institute name (`Chemistry Point, Jhansi`) and chapter title, followed by a **2-second start pause**, and finishes with a **2-second end pause** after its last real action. If `DEMO_YOUTUBE_ID` is not set to a real 11-character YouTube video ID, a clear warning is printed at the start.

To convert all `.webm` recordings in `demo-videos/` to `.mp4` (H.264, `yuv420p`, `faststart`):

```bash
npm run demo:convert
```

*(If `ffmpeg` is not installed on Windows, `npm run demo:convert` prints `winget install Gyan.FFmpeg` and exits cleanly.)*

To use a custom `DEMO_PASSWORD`:

```bash
ALLOW_DEMO_RESET=true DEMO_PASSWORD="YourCustomDemoPass#99" npm run demo:record:all
```

---

## 5. How to Re-Record One Chapter Only

Pass `--grep "Chapter N:"` with `ALLOW_DEMO_RESET=true`:

```bash
# Re-record Chapter 1 only:
ALLOW_DEMO_RESET=true npm run demo:record -- --grep "Chapter 1:"

# Re-record Chapter 2 only:
ALLOW_DEMO_RESET=true npm run demo:record -- --grep "Chapter 2:"

# Re-record Chapter 3 only:
ALLOW_DEMO_RESET=true npm run demo:record -- --grep "Chapter 3:"

# Re-record Chapter 4 only:
ALLOW_DEMO_RESET=true npm run demo:record -- --grep "Chapter 4:"

# Re-record Chapter 5 only:
ALLOW_DEMO_RESET=true npm run demo:record -- --grep "Chapter 5:"
```

---

## 6. How to Add a Voiceover Afterwards

### Option A: Using `ffmpeg` (Command Line)
1. Record your voiceover for a chapter as `voiceover-ch01.m4a` while watching `demo-videos/01-admin-setup-and-enrolment.webm`.
2. Merge the video and voiceover into an `.mp4` file:
   ```bash
   ffmpeg -i demo-videos/01-admin-setup-and-enrolment.webm \
          -i voiceover-ch01.m4a \
          -c:v libx264 -pix_fmt yuv420p -crf 20 \
          -c:a aac -b:a 128k \
          -shortest \
          demo-videos/01-admin-setup-and-enrolment-voiced.mp4
   ```

### Option B: Using CapCut, DaVinci Resolve, or iMovie
Import the `.webm` file from `demo-videos/`, record your voiceover reading the bottom caption banner as each step appears, and export at `1280 × 720` for Staff chapters (`01`, `02`, `04`, `05`) or `390 × 844` for the Student mobile chapter (`03`).
