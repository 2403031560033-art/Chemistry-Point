# CoachingOS — Admin User Guide (`docs/ADMIN_GUIDE.md`)

Welcome to the **CoachingOS Admin Portal** for **Chemistry Point**. This guide explains every task you can perform using the exact menu names shown in the left sidebar.

---

## 1. Signing In & First-Time Password Change

1. Open the CoachingOS web address and enter your **ID (Student ID / Teacher ID / Username)** and **Password**, then click **Sign in**.
2. On your very first login (or after a password reset), CoachingOS shows the **Set your personal password** screen. Enter your current temporary password and choose a strong personal password (at least 8 characters, including uppercase, lowercase, number, and symbol), then click **Save new password**.

---

## 2. Left Sidebar Menu Overview

Your Admin sidebar has these menu items from top to bottom:
- **Overview**
- **Students**
- **Teachers**
- **Batches**
- **Courses**
- **Classes**
- **Tests & Quizzes**
- **Fees**
- **Reports**
- **Feedback Forms**
- **Settings**
- **Profile & security**

---

## 3. Managing Subjects & Courses (**Courses** Menu)

1. Click **Courses** in the left sidebar.
2. **Add a Subject:** Type the subject name (for example, `Chemistry`) into **New subject name** and click **Add subject**.
3. **Create a Course:** Click **Create course**, enter the **Course title** (for example, `Class 12 Physical Chemistry`), select the **Subject**, add an optional description, and click **Create course**.
4. **Edit or Change Status:** You can edit any course or change its status (`ACTIVE`, `INACTIVE`, `COMPLETED`, `ARCHIVED`).

---

## 4. Managing Batches & Ranker Recommendations (**Batches** Menu)

1. Click **Batches** in the left sidebar.
2. **Create a Batch:** Click **Create batch** and fill in:
   - **Batch name** (for example, `Class 12 JEE Target`)
   - **Batch code** (for example, `XII-JEE-1`)
   - **Batch type:** `NORMAL` (regular batch) or `RANKER` (unlocks the Weekly Study Planner for enrolled students)
   - **Exam track:** `BOARDS` (no negative marking, no quizzes), `JEE`, or `NEET`
   - Check the **Courses** and **Teachers** assigned to this batch, then click **Create batch**.
3. **Manage Roster & Enrol Students:** On any batch row, click **Manage & roster** to assign/remove teachers, link/unlink courses, or enrol students into the batch.
4. **Ranker Recommendations & Candidates:** At the bottom of the **Batches** page, you can review **Teacher Recommendations for Ranker Batch** and click **Approve** or **Decline** (with an optional decision note). Approving records your decision; you then enrol or transfer the student into the Ranker batch whenever you are ready.

---

## 5. Managing Teachers (**Teachers** Menu)

1. Click **Teachers** in the left sidebar.
2. **Create a Teacher:** Click **Create teacher**, enter:
   - **Teacher ID** (for example, `TCH-101` — the teacher signs in with this ID)
   - **Full name**, optional phone/email/qualification
   - **Subject (one subject per teacher)**
   - **Initial temporary password** (the teacher will be forced to change this on first login)
   - Check any **Batches** to assign, then click **Create teacher**.
3. **Reset Password / Archive / Delete Permanently:**
   - Click **Reset password** if a teacher forgets their password. This immediately logs out their old session and gives them a new temporary password.
   - Click **Status** to mark a teacher `INACTIVE` or `ARCHIVED` (archived teachers cannot sign in, and all their past classes and records stay intact).
   - Click **Delete permanently** *only* for a brand-new account created by mistake that has zero classes, materials, lectures, tests, recommendations, or batch assignments. You must type the exact Teacher ID and enter a reason. Once deleted, that Teacher ID can never be reused.

---

## 6. Managing Students, Enrolments & Batch Transfers (**Students** Menu)

1. Click **Students** in the left sidebar.
2. **Create a Student:** Click **Create student**, enter:
   - **Student ID** (for example, `STU-1001` — the student signs in with this ID)
   - **Full name**, guardian name, guardian phone, and student phone
   - **Initial temporary password**
   - Check one or more **Batches** to enrol the student (a student can be enrolled in a Normal batch and a Ranker batch at the same time).
   - Click **Create student**.
3. **Transfer, Drop, or Complete a Batch Enrolment:** Click **Enrolments** on a student row to transfer them from one batch to another (atomic transfer with reason), mark an enrolment `COMPLETED` or `DROPPED`, or add a new batch enrolment.
4. **Reset Password / Archive / Delete Permanently:**
   - Use **Reset password** when a student forgets their password.
   - Use **Archive** when a student leaves the institute.
   - **Delete permanently** is allowed *only* if the student has zero fee accounts, zero attendance records, zero test attempts/results, and zero enrolment history. If the student has any records, CoachingOS will block permanent deletion and tell you to **Archive** the account instead.

---

## 7. Managing Live & Offline Classes, Notes & Recorded Lectures (**Classes** Menu)

1. Click **Classes** in the left sidebar.
2. **Schedule a Class:** Click **Schedule class**, select the **Batch**, **Teacher**, **Class type** (`LIVE` or `OFFLINE`), start/end time, and for a `LIVE` class paste the **YouTube Unlisted link or 11-char Video ID**.
   - If a teacher or batch already has an overlapping class at that time, CoachingOS warns you (`409 SCHEDULE_CONFLICT`). As Admin, you can check **Override conflict** and enter a mandatory override reason.
3. **Status Transitions & Live Join Records:**
   - Teachers or Admin can click **Go Live** (`SCHEDULED → LIVE`) and **End Class** (`LIVE → COMPLETED`).
   - Only Admin can cancel a class that is already `LIVE` (requires a mandatory reason).
   - Click **Joins** on any live class to see which students pressed **Join class** and their first join timestamp.
   - Click **Attendance** on any class to view, mark, or correct attendance (editing an already-saved attendance record requires a mandatory correction reason).
4. **Study Materials & Recorded Lectures Tabs:** Use the tabs on the **Classes** page to upload PDF/DOCX/PPTX/JPG/PNG study notes (up to 25 MB), replace a file, or add recorded YouTube lectures.

---

## 8. Managing MCQ Tests, Quizzes & Subjective Tests (**Tests & Quizzes** Menu)

1. Click **Tests & Quizzes** in the left sidebar.
2. You can create and manage all three assessment types for any batch:
   - **TEST (MCQ):** Timed window (`startAt` + duration). Negative marking is allowed only for `JEE` and `NEET` batches (never for `BOARDS`).
   - **QUIZ (MCQ):** Open until `endAt`, untimed, only for `JEE` and `NEET` batches.
   - **SUBJECTIVE (Handwritten Image-Answer Test):** Students view question prompts and upload 1–4 photos (JPG/PNG/WEBP, max 5 MB each) per question during the test window + 15-minute upload grace period.
3. **Publishing Results, Re-attempts & CSV Export:**
   - Once an attempt starts, questions and marks are locked.
   - For subjective tests, click **Results → Grade** to view student answer photos alongside your private Model Answer and Marking Checklist, enter marks and comments, and click **Save grade**. Results can only be published after all submitted attempts are graded.
   - Click **Grant re-attempt** (with a mandatory reason) if a student lost connectivity and needs a new attempt.
   - Click **Export CSV** inside Results to download a spreadsheet-safe CSV of all student scores.

---

## 9. Managing Fee Plans, Student Fee Accounts, Payments & Reversals (**Fees** Menu)

1. Click **Fees** in the left sidebar.
2. **Set a Course Fee Plan:** Choose a **Course**, enter **Total fee (in paise)** (for example, `1200000` for ₹12,000.00), **Monthly instalments**, and **Due day of month (1–28)**, then click **Save plan**.
3. **Create a Student Fee Account:** Click **Create student fee account**, select the **Student**, **Course**, and **Start month**, then click **Create fee account**.
   - Before any payment is recorded on an account, you can edit custom instalment amounts or due dates (the sum must still equal the total course fee).
4. **Record a Payment & Print Receipt:**
   - Click **Record payment** on a student's fee account, enter the **Amount (in paise)**, **Payment method** (`CASH`, `UPI`, `BANK_TRANSFER`, or `CHEQUE`), **Payment date**, and optional reference/note, then click **Confirm payment**.
   - CoachingOS allocates the payment to the oldest unpaid instalments first and opens a printable **Fee Receipt** (`CP/YYYY-YY/0001`).
5. **Reverse a Mistaken Payment (Admin Only):**
   - Fee ledger rows are never edited or deleted. If a payment was entered by mistake, click **Ledger & receipts → Reverse payment**, enter a **Mandatory reversal reason**, and click **Confirm reversal**.
   - CoachingOS appends a compensating `REVERSAL` entry, marks the receipt `REVERSED`, and restores the student's unpaid instalment balance.

---

## 10. Viewing Institute Reports (**Reports** Menu)

1. Click **Reports** in the left sidebar.
2. Select a **From date (IST)** and **To date (IST)** (defaults to the current month) and click **Apply range**.
3. Review the four real-data tables:
   - **Fee Collection Report:** Net collected in the date range, split by payment method (`CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`), total outstanding across all fee accounts, overdue instalments, and **Export Fee Report CSV**.
   - **Attendance Report (Per Batch):** Completed/live classes in range, present/late/excused/absent counts, attendance percentage, and **Export Attendance CSV**.
   - **Tests & Quizzes Report (Per Batch):** Number of published assessments and average percentage across published results.
   - **People Summary:** Active and archived counts for Students, Teachers, and Managers, plus active enrolments per batch.

---

## 11. Managing Google Forms Feedback Links (**Feedback Forms** Menu)

1. Click **Feedback Forms** in the left sidebar.
2. Enter the **Form title**, paste a **Google Form URL** (`https://forms.gle/...` or `https://docs.google.com/forms/...`), add an optional description, and click **Add feedback form**.
3. Use the **Activate / Deactivate** button to control which feedback forms appear on the Student **Home** page.

---

## 12. Institute Settings & Manager Accounts (**Settings** Menu)

1. Click **Settings** in the left sidebar.
2. **Institute Receipt Details:** Update the institute name (`Chemistry Point`), address, phone numbers, and optional GST number printed on fee receipts.
3. **Fee Desk Manager Accounts:** Create, edit, reset passwords for, archive, or permanently delete (only if unused) **Manager** accounts. Managers can only record fee payments, print receipts, and view the Fee Collection Report.
