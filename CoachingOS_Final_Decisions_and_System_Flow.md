# CoachingOS — Final Decisions and System Flow

**Client:** Chemistry Point, Jhansi (single institute, about 300 students, classes 9–12 including JEE and NEET).
**Rule:** This document overrides the PRD wherever they conflict (database, live classes, file storage). For everything else, the PRD stays the source of truth. Attach this file with every phase prompt.

---

## 1. Final decisions

| Area | Decision |
|---|---|
| Portals | Three separate portals: Admin, Teacher, Student |
| Database | **PostgreSQL** with Prisma ORM. Money stored as integer paise. Use database transactions for payments |
| File storage | **Supabase Storage**, private buckets only. Used for notes, study materials and receipts. Postgres stores only the file path and details |
| Live classes | **YouTube Live (unlisted) on the client's own channel.** Shown inside the platform with an embedded player. No LiveKit, WebRTC, Egress or recording pipeline |
| Recordings | The saved YouTube video. Its link is stored in Postgres and shown as the recorded lecture. We do not store video files |
| Live attendance | Student logs in and presses "Join class"; this is saved as a join record. Teacher reviews and finalises attendance. YouTube does not tell us who watched |
| Accounts | Admin creates all accounts. Students cannot self-register. No public admin signup |
| Auth | JWT access tokens, rotating refresh tokens, roles ADMIN / TEACHER / STUDENT, checked on the backend |
| Payments | No payment gateway. Admin records payments manually (UPI, cash, bank transfer, cheque). Append-only ledger, reversals only |
| Reminders | Automatic fee reminders using Redis + BullMQ. Only claim delivery when a provider confirms it |
| Study planner | Rules-based. No AI |
| Ranker Batch and feedback | As in the PRD. Feedback uses Google Forms links |
| Design | Brown #3B241B, beige #F2E8DA, light blue #8EC5FF, soft white #FFFCF7. Admin and Teacher desktop-first, Student mobile-first |
| Out of V1 | Payment gateway, mobile app, multiple institutes, SEO / Search Console, own video streaming, AI |
| Client pays directly | Domain, hosting, database and storage hosting, SMS/email. YouTube is free |
| Build method | One phase at a time. Stop after each phase and review |

### What changed from the PRD

| PRD said | Now |
|---|---|
| MongoDB + Mongoose | PostgreSQL + Prisma |
| LiveKit, WebRTC, Egress, recording webhooks | YouTube Live link + embedded player |
| Private S3-compatible storage | Supabase Storage (private) |
| Test with 100 live viewers | Not needed; YouTube carries the video |
| Recording stored in our storage | Recording is the same YouTube video |

---

## 2. System flow

```mermaid
flowchart TD
  AD[Admin portal] --> API
  TE[Teacher portal] --> API
  ST[Student portal] --> API
  API[Backend API: login, role checks, business rules] --> PG[(PostgreSQL: records, links, ledger)]
  API --> SB[(Supabase Storage: private notes and files)]
  API --> Q[Redis + BullMQ: fee reminders]
  TE -. creates live and copies link .-> YT[YouTube Live, unlisted, client channel]
  ST -. watches embedded player .-> YT
```

### One day in the institute

1. **Admin** creates courses, batches, teachers and students, and enrols students in batches.
2. **Teacher** schedules a class and pastes the unlisted YouTube Live link. Notes are uploaded to Supabase (private).
3. **Student** logs in and sees only the classes of their own batch.
4. At class time the student presses **Join class**. The player opens inside the platform and a join record is saved.
5. After class, YouTube saves the recording. **Teacher** publishes the same link as the recorded lecture.
6. **Teacher** reviews attendance (pre-filled from join records) and finalises it.
7. **Teacher** creates tests. **Student** attempts them and sees published results only.
8. **Admin** records a payment manually. The ledger, balance and receipt update. Reminders go out automatically for unpaid fees.
9. **Student** fills the daily check-in and gets a study plan for the day.

### Who sees what
- **Admin:** the whole institute.
- **Teacher:** only assigned batches, students and classes. No fee access.
- **Student:** only their own profile, classes, files, attendance, results and fees.

---

## 3. Phases

| Phase | Goal |
|---|---|
| 0 | Audit the repository and plan |
| 1 | Foundation, login, roles and permissions |
| 2 | Students, teachers, courses, batches, enrolments |
| 3 | Class schedule, notes and study material (Supabase) |
| 4 | YouTube Live classes, join records, recordings |
| 5 | Attendance, tests, quizzes, results |
| 6 | Fees, manual payments, receipts, reminders |
| 7 | Daily check-in, study planner, Ranker Batch, feedback |
| 8 | Notifications, reports, security, testing, deployment |

Prompts for each phase are in `CoachingOS_Antigravity_Phase_Wise_Prompts_v2.md`.

---

## 4. Known limits (tell the client)
- An unlisted YouTube link can be shared by a student.
- YouTube may show ads or suggested videos in the player.
- YouTube does not show which student watched; attendance depends on the Join button and teacher review.
- No hand-raise or two-way video in V1. Doubts go through YouTube chat or a form.
