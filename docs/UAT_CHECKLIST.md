# CoachingOS — Pre-Go-Live User Acceptance Testing Checklist (`docs/UAT_CHECKLIST.md`)

Complete every step in this checklist on **staging / pre-production** using:
- One **desktop/laptop computer** (for Admin, Manager, and Teacher steps)
- One **real mobile phone** (Android or iPhone over 4G/5G/Wi-Fi for Student steps and handwritten photo upload)
- One **real YouTube Unlisted live stream** and one **real YouTube Unlisted recorded video** on Chemistry Point's YouTube channel (with **Allow embedding** enabled)

Mark each checkbox `[x]` only after observing the expected result.

---

## 1. First-Time Login & Forced Password Change
- [ ] **1.1 Admin Sign-In:** Sign in as the bootstrapped Admin account (`CP-ADMIN-01`). Verify that CoachingOS forces a password change before allowing access to **Overview**.
- [ ] **1.2 Setup Accounts:** Create Subject `Chemistry`, Course `Class 12 JEE Chemistry`, Batch `JEE-UAT-1` (`NORMAL`, `JEE` exam track), Batch `BOARDS-UAT-1` (`NORMAL`, `BOARDS` exam track), Teacher `TCH-UAT-1`, Manager `MGR-UAT-1`, and Student `STU-UAT-1` enrolled in `JEE-UAT-1` and `BOARDS-UAT-1`.
- [ ] **1.3 Mobile Phone Student Login:** On the real mobile phone, open CoachingOS, sign in as `STU-UAT-1` with the temporary password, and complete the forced password change screen. Verify that signing in again on a second phone browser logs out the first phone session (`One active session per user`).

---

## 2. Live Class, Real YouTube Unlisted Embed & Join Record
- [ ] **2.1 Teacher Schedules Live Class:** Sign in as `TCH-UAT-1`, open **Live classes → Schedule class**, select `JEE-UAT-1`, paste the URL of a real **Unlisted YouTube Live stream**, check **Publish immediately**, and click **Save class**.
- [ ] **2.2 Teacher Goes Live:** Start the stream in YouTube Studio/OBS, then click **Go Live** in CoachingOS (`SCHEDULED → LIVE`).
- [ ] **2.3 Student Presses Join on Mobile Phone:** On the mobile phone (`STU-UAT-1`), open **Schedule & Notes**, tap **Join class**, and verify:
  - The embedded `youtube-nocookie.com` video player loads and plays audio/video cleanly on the phone without browser console or CSP errors.
  - No raw YouTube share URL is displayed in the student UI.
- [ ] **2.4 Teacher Verifies Join Timestamp:** On the Teacher laptop, click **Joins** on the live class row and confirm `STU-UAT-1` appears with their exact join timestamp (tapping **Join class** again on the phone does not change the first timestamp).
- [ ] **2.5 End Class & Publish Recording:** Click **End Class** (`LIVE → COMPLETED`), then click **Publish Recording**. On the student phone, verify the recording plays under **Schedule & Notes → Recorded Lectures**.

---

## 3. Attendance Pre-Fill, Save, Correction & Student Percentage
- [ ] **3.1 Pre-Filled Attendance from Join:** As `TCH-UAT-1`, click **Attendance** on the completed live class. Confirm `STU-UAT-1` is pre-filled as `PRESENT` from the live join record.
- [ ] **3.2 Save & Student View:** Click **Save attendance**. On the student phone, open **Attendance** and confirm overall attendance shows `100%` and status `PRESENT`.
- [ ] **3.3 Attendance Correction with Reason:** As `TCH-UAT-1`, reopen the attendance sheet, change `STU-UAT-1` to `LATE`, verify that saving is refused without a correction reason, enter reason `Joined 10 mins after roll call`, and save.

---

## 4. MCQ Test, Negative Marking Rules & Auto-Submit
- [ ] **4.1 BOARDS Batch Blocks Negative Marking & Quizzes:** As `TCH-UAT-1`, open **Tests & Quizzes → Create assessment**, select `BOARDS-UAT-1`, and verify that **QUIZ** or **Negative marking** is rejected with a clear message.
- [ ] **4.2 JEE MCQ Test with Negative Marking:** Create a published MCQ **TEST** on `JEE-UAT-1` (`+4` per correct, `-1` per wrong) with 2 questions (and upload a real diagram image on Question 1).
- [ ] **4.3 Student Takes Test on Phone:** On the mobile phone, open **Tests & Quizzes**, tap **Start assessment**, verify the diagram image loads, answer Question 1 correctly and Question 2 wrongly, reload the page mid-test to confirm answers and countdown timer resume cleanly, and tap **Submit assessment**.
- [ ] **4.4 Results Hidden Until Published:** Verify the student phone shows `Result pending teacher publication` and does not reveal the score or correct answers in the network tab.
- [ ] **4.5 Publish Results:** As `TCH-UAT-1`, click **Publish results**. Reload on the student phone and confirm the score shows `3 / 8` (`+4 - 1 = 3`).

---

## 5. Subjective Test & Real Phone Camera Photo Upload (Including Rotated Portrait/Landscape Photos)
- [ ] **5.1 Teacher Creates Subjective Test:** As `TCH-UAT-1`, create a **SUBJECTIVE** assessment on `BOARDS-UAT-1` with 1 question (`5 marks`), enter a private **Model answer** (`PRIVATE_MODEL_ANSWER_CHECK`), and publish the test.
- [ ] **5.2 Student Uploads Photos from Phone Camera:** On the mobile phone (`STU-UAT-1`), start the subjective test:
  - Upload **Photo 1** taken in **Portrait (vertical)** orientation directly from the phone camera/gallery.
  - Upload **Photo 2** taken in **Landscape (horizontal / rotated 90°)** orientation.
  - Verify both thumbnails upload within the 5 MB limit and appear under Question 1.
  - Tap **Submit assessment**.
- [ ] **5.3 Teacher Grades with Rotation & Zoom:** On the Teacher laptop, open **Results → Grade** for `STU-UAT-1`:
  - Verify both phone photos render clearly and test the **Rotate** button on the rotated photo so it can be read right-side up.
  - Confirm the private **Model answer** is visible to the teacher.
  - Award `4` marks with comment `Clear diagram, missed unit on final line`, click **Save grade**, and click **Publish results**.
- [ ] **5.4 Student Views Marks & Comments:** On the student phone, reload **Tests & Quizzes**, confirm `Your Score: 4 / 5` and the teacher comment are visible, and confirm `PRIVATE_MODEL_ANSWER_CHECK` is nowhere on the page.

---

## 6. Fee Plans, Cash & UPI Payments, Receipt Print & Payment Reversal
- [ ] **6.1 Admin Creates Fee Plan & Account:** As Admin, open **Fees**, create a fee plan for `Class 12 JEE Chemistry` (`₹12,000.00` = `1200000` paise, 3 monthly instalments, due day `10`), and create a fee account for `STU-UAT-1`.
- [ ] **6.2 Manager Records CASH & UPI Payments:** Sign in as `MGR-UAT-1`, open **Fees & Receipts**:
  - Record a `CASH` payment of `400000` paise (`₹4,000.00`). Verify the printable receipt (`CP/YYYY-YY/0001`) shows Chemistry Point's Jhansi address and phone numbers.
  - Record a `UPI` payment of `200000` paise (`₹2,000.00`) with reference `UPI-UAT-12345`. Verify receipt `CP/YYYY-YY/0002` is sequential and shows the remaining balance (`₹6,000.00`).
  - Test **Print receipt** on the office printer.
- [ ] **6.3 Manager Isolation Check:** While signed in as `MGR-UAT-1`, try visiting `/admin` or `/teacher` and confirm **Access denied (403)** is shown.
- [ ] **6.4 Admin Reverses Mistaken Payment:** As Admin, open **Fees → Ledger & receipts** for `STU-UAT-1`, click **Reverse payment** on the `₹2,000.00` UPI entry with reason `UAT reversal test`, and confirm the receipt status becomes `REVERSED` and the student's outstanding balance returns to `₹8,000.00`.

---

## 7. Ranker Batch Recommendation & Weekly Study Planner
- [ ] **7.1 Teacher Recommends Student:** As `TCH-UAT-1`, open **My batches**, click **Recommend for Ranker** next to `STU-UAT-1`, and submit a recommendation note.
- [ ] **7.2 Admin Approves & Enrols in Ranker Batch:** As Admin, open **Batches**, click **Approve** on the recommendation, create a `RANKER` batch `RANKER-UAT-1` (`JEE`), assign `TCH-UAT-1`, and enrol `STU-UAT-1`.
- [ ] **7.3 Student Submits Weekly Check-In on Phone:** On the mobile phone (`STU-UAT-1`), verify **Planner** now appears in the menu. Open **Planner**, enter daily study hours, add 1 `WEAK` topic and 1 `STRONG` topic, and tap **Submit weekly check-in & generate plan**.
- [ ] **7.4 Verify Mid-Week Rule & Task Completion:** Confirm no tasks are scheduled on days of the week that have already passed, tap **Complete** on one task, and verify as `TCH-UAT-1` under **My batches → View weekly report** that the teacher sees the updated progress and published test marks.

---

## 8. Notifications & Feedback Form Link
- [ ] **8.1 Feedback Form Link:** As Admin, open **Feedback Forms**, add a real Google Form link (`https://forms.gle/...`), and verify it appears on the student phone under **Home** and opens Google Forms in a new tab.
- [ ] **8.2 In-App Notifications:** On the student phone, tap the top-right **Notifications** bell, verify notifications appear for the live class and published test results (without marks in the notification text), and tap **Mark read** to confirm the unread badge count decreases.

---

## 9. Reports & Safe Permanent Delete Refusal
- [ ] **9.1 Admin Reports:** As Admin, open **Reports** and verify the **Fee Collection Report** (net of the reversal), **Attendance Report**, **Tests & Quizzes Report**, and **People Summary** match the UAT records created above. Also sign in as `MGR-UAT-1`, open **Fee Reports**, and confirm the Manager sees only the Fee Collection Report.
- [ ] **9.2 Safe Permanent Delete Refusal:** As Admin, open **Students**, click **Delete permanently** on `STU-UAT-1`, type `STU-UAT-1` and a reason, and confirm CoachingOS **refuses** deletion because `STU-UAT-1` has real fee, attendance, and test records, instructing you to **Archive** the account instead.
- [ ] **9.3 Clean Mistaken Account Delete:** Create a dummy student `STU-MISTAKE-UAT` with zero records, click **Delete permanently**, confirm it is deleted, and confirm you cannot create another user with ID `STU-MISTAKE-UAT`.

---

## 10. Database Backup & Restore Verification
- [ ] **10.1 Run Backup & Restore on Server:** On the server terminal, run `./scripts/backup-db.sh` to create a `.sql.gz` dump, restore it into a temporary verification database, and confirm all row counts, fee ledger balances, and append-only triggers (`audit_log_immutable`, `fee_ledger_entry_immutable`, `fee_payment_allocation_immutable`) remain intact before clearing the UAT data or going live.
