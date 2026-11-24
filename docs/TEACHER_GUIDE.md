# CoachingOS — Teacher User Guide (`docs/TEACHER_GUIDE.md`)

Welcome to the **CoachingOS Teacher Portal** for **Chemistry Point**. You only see and manage the batches, students, classes, study materials, and tests assigned to you.

---

## 1. Signing In & First-Time Password Change

1. Open the CoachingOS web address and enter your **ID (Student ID / Teacher ID / Username)** (for example, `TCH-101`) and **Password**, then click **Sign in**.
2. On your first login, complete the **Set your personal password** screen by entering your temporary password and choosing a strong personal password (at least 8 characters with uppercase, lowercase, number, and symbol).

---

## 2. Left Sidebar Menu Overview

Your Teacher sidebar has these menu items:
- **Dashboard**
- **My batches**
- **My students**
- **Live classes**
- **Attendance**
- **Tests & Quizzes**
- **Upload notes**
- **Recorded lectures**
- **Profile & security**

---

## 3. Viewing Your Batches, Ranker Candidates & Weekly Study Reports (**My batches** Menu)

1. Click **My batches** in the left sidebar to see every batch assigned to you, its exam track (`BOARDS`, `JEE`, or `NEET`), and batch type (`NORMAL` or `RANKER`).
2. **View Ranker Student Weekly Study Reports:**
   - For students enrolled in a `RANKER` batch assigned to you, click **View weekly report** next to the student's name to inspect their weekly planned vs. completed study hours, weak/strong self-reported topics, completed/skipped tasks, and published test marks for that week.
3. **Recommend a Student for Ranker Batch:**
   - In the **Ranker Candidates (Sorted by Published Result Average)** table, review your students' published test averages.
   - Click **Recommend for Ranker** next to a high-performing student, write a short **Recommendation note**, and click **Submit recommendation**. You can track whether Admin has marked your recommendation `PENDING`, `APPROVED`, or `DECLINED`.

---

## 4. Scheduling & Running Live or Offline Classes (**Live classes** Menu)

1. Click **Live classes** in the left sidebar.
2. **Schedule a Class:**
   - Click **Schedule class**.
   - Select your **Batch**, enter the **Class title**, choose **Class type** (`LIVE` or `OFFLINE`), and set the start and end times.
   - For a `LIVE` class, paste your **YouTube Unlisted link or 11-char Video ID** (from YouTube Studio, with **Unlisted** visibility and **Allow embedding** enabled).
   - Check **Publish immediately** when ready for students to see it on their schedule (and receive an upcoming class notification), then click **Save class**.
3. **Starting & Ending a Live Class:**
   - When you start streaming on YouTube, click **Go Live** on the class row in CoachingOS (`SCHEDULED → LIVE`). Enrolled students immediately see the **Join class** button and receive a "Live now" notification.
   - When your lecture finishes, click **End Class** (`LIVE → COMPLETED`).
   - If the same YouTube video remains available as the class recording, click **Publish Recording** to add it directly to **Recorded lectures** for that batch.
4. **Viewing Live Join Records:**
   - Click **Joins** on a class row to see every student who clicked **Join class** and the exact time they first joined.

---

## 5. Marking & Exporting Attendance (**Attendance** or **Live classes** Menu)

1. Click **Attendance** in the left sidebar (or click **Attendance** on any class row under **Live classes**).
2. **Pre-filled Suggestions for Live Classes:**
   - If the class was a `LIVE` class and attendance has not been saved yet, CoachingOS pre-fills `PRESENT` for students who pressed **Join class** and `ABSENT` for others. Review the list before saving.
3. **Save Attendance:**
   - Set each student's status (`PRESENT`, `ABSENT`, `LATE`, or `EXCUSED`), add an optional note, and click **Save attendance**.
4. **Correcting Already-Saved Attendance:**
   - Within **7 days** of the class (`TEACHER_ATTENDANCE_CORRECTION_WINDOW_DAYS = 7` in `backend/src/modules/attendance/attendance.routes.ts`), you can edit an already-saved attendance record by clicking **Correct**, choosing the new status, and typing a **Mandatory correction reason** (every change is saved in the correction history). After 7 days, ask the Admin if a correction is needed (Admin has no time limit).
5. **Export Attendance CSV:**
   - Click **Export Attendance CSV** to download the attendance sheet for your batch.

---

## 6. Creating & Grading Tests & Quizzes (**Tests & Quizzes** Menu)

1. Click **Tests & Quizzes** in the left sidebar and click **Create assessment**.
2. **Choose Assessment Type & Rules:**
   - **TEST (MCQ):** Fixed start time and duration in minutes. Students can start during the window; attempts auto-submit when time expires.
   - **QUIZ (MCQ):** Untimed practice quiz open until a deadline (`JEE` and `NEET` batches only — quizzes are disabled for `BOARDS` batches).
   - **SUBJECTIVE (Handwritten Photo Test):** Students view question prompts and upload 1–4 photos of their handwritten answers per question during the test window + 15-minute upload grace period.
   - **Negative Marking:** Available only on `JEE` and `NEET` batches (whole-number marks only). `BOARDS` batches never allow negative marking.
3. **Add Questions & Publish:**
   - For MCQ tests/quizzes: enter the **Question prompt**, options **A, B, C, D**, select the **Correct option**, optionally upload a diagram image (JPG/PNG/WEBP up to 5 MB), and click **Add question**.
   - For Subjective tests: enter the **Question prompt**, **Max marks**, and optional **Model answer** and **Marking checklist** (these are strictly private to teachers/Admin and never sent to students), then click **Add subjective question**.
   - Click **Publish assessment** when ready. *(Once any student starts an attempt, questions and marks are locked.)*
4. **Grading Subjective Tests & Publishing Results:**
   - Click **Results** on the assessment row.
   - For Subjective tests, click **Grade** next to each student's attempt to inspect their uploaded answer photos (with rotate/zoom controls), enter **Marks awarded** (`0` up to the question's max marks) and an optional **Teacher comment**, and click **Save grade**.
   - Once all submitted attempts are graded, click **Publish results**. Students can then see their own marks and receive a result notification.
5. **Granting a Re-attempt & Exporting CSV:**
   - If a student had an internet or power failure, open **Results**, select the student under **Grant Re-attempt**, enter a **Mandatory reason**, and click **Grant re-attempt**. Their old attempt is preserved in history.
   - Click **Export Results CSV** inside the Results dialog to download the mark sheet.

---

## 7. Uploading Study Notes (**Upload notes** Menu)

1. Click **Upload notes** in the left sidebar.
2. Select your **Batch**, enter a **Title** and optional description, choose a file (`PDF`, `DOC`, `DOCX`, `PPT`, `PPTX`, `JPG`, or `PNG`, up to **25 MB**), and click **Upload material**.
3. If you spot a typo in a worksheet later, click **Replace file** on that row to upload a corrected file.

---

## 8. Adding Recorded Lectures (**Recorded lectures** Menu)

1. Click **Recorded lectures** in the left sidebar and click **Add recorded lecture**.
2. Select your **Batch**, enter the **Lecture title**, paste the **YouTube Unlisted link or 11-char Video ID**, enter optional duration in minutes, and click **Save recorded lecture**.
