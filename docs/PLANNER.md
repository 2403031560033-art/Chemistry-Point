# CoachingOS — Ranker Batch Deterministic Weekly Planner Algorithm (Phase 7A, D-32b)

## 1. Overview & Constraints
- **Eligibility:** Available exclusively to students with an `ACTIVE` enrolment in at least one `Batch` of `type = RANKER`.
- **Week boundary:** Monday (`dayIndex = 0`) through Sunday (`dayIndex = 6`) in institute time zone (`Asia/Kolkata`, `IST`, `UTC+05:30`).
- **Determinism:** Pure, rules-based function `generateDeterministicWeeklyPlan(input)`. No randomness, no timestamps in scheduling logic, and no AI. Identical inputs always produce the exact same list of tasks.
- **Granularity:** All durations are multiples of **15 minutes** (`1 unit = 15 minutes`).

---

## 2. Inputs
1. `weekStartDate`: Monday `YYYY-MM-DD` in IST.
2. `dailyHours`: Array of 7 integers `[h_0, h_1, ..., h_6]` for Monday..Sunday, each in `0..16` (`0` = rest day).
   - **Mid-week check-in rule (past days ignored):** If a student submits their weekly check-in in the middle of the week (`todayIst > weekStartDate`), any day `d` whose calendar date in IST (`weekStartDate + d days`) is strictly before `todayIst` (`dayDateIst < todayIst`) has its available minutes set to `0` (`dayAvailableMinutes[d] = 0`). The weekly minutes are divided **only over `todayIst` and the remaining days of the week**. Furthermore, a student cannot reschedule a task onto a day that has already passed (`dayDateIst < todayIst` → `400 PAST_DAY_RESCHEDULE_NOT_ALLOWED`).
   - Daily available minutes: `dayAvailableMinutes[d] = (dayDateIst < todayIst) ? 0 : h_d * 60`.
   - Daily available 15-minute units: `dayUnits[d] = dayAvailableMinutes[d] / 15`.
   - Total weekly 15-minute units: `totalUnits = sum(dayUnits[0..6])`.
3. `topics`: `1..30` student-entered topics in submission order `i = 0 .. N-1`, each with:
   - `name`: trimmed plain text (`1..100` characters)
   - `level`: `'WEAK' | 'OK' | 'STRONG'`
   - `note`: optional plain text

---

## 3. Step 1 — Topic Weighting & 15-Minute Unit Allocation
Each topic `i` has weight `w_i`:
- `WEAK` → `3`
- `OK` → `2`
- `STRONG` → `1`

Let `W = sum(w_i)`. If `totalUnits === 0`, zero tasks are generated.

Otherwise, each topic's exact proportional share in 15-minute units is:
$$q_i = \frac{\text{totalUnits} \times w_i}{W}$$

Using Hamilton / Largest-Remainder allocation in 15-minute units:
1. Base integer units: `u_i = floor(q_i)`.
2. Remainder: `r_i = q_i - u_i`.
3. Leftover units `L = totalUnits - sum(u_i)` are distributed `+1` unit at a time to topics sorted by:
   - Largest remainder `r_i` descending,
   - Higher priority weight `w_i` descending (`WEAK > OK > STRONG`),
   - Original topic index `i` ascending.
4. **Block-size smoothing (`30..60` minutes):**
   - Since each scheduled block must be `30`, `45`, or `60` minutes (`2`, `3`, or `4` units of 15 minutes), any topic that received `u_i === 1` unit (`15` min) when `totalUnits >= 2` transfers its single unit to the highest-weight topic (or combines into a `2`-unit `30`-min block) so every scheduled block is between **30 and 60 minutes**.

This guarantees:
- $\sum u_i \times 15 = \sum \text{dayAvailableMinutes}[d]$ (when feasible within daily capacity),
- A `WEAK` topic always receives at least as many (and strictly more whenever `totalUnits` allows) minutes as a `STRONG` topic.

---

## 4. Step 2 — Splitting Topic Units into 30–60 Minute Blocks
For each topic `i` with `u_i >= 2` units (`>= 30` minutes):
- For **`STRONG`** topics:
  - Reserve one **30-minute (`2`-unit) end-of-week revision block** tagged `isRevision = true` with reason `"Marked strong: end-of-week revision"`.
  - Any remaining units on that `STRONG` topic are decomposed into blocks of `4`, `3`, or `2` units (`60`, `45`, or `30` minutes) with reason `"Marked strong: consolidation practice"`.
- For **`WEAK`** and **`OK`** topics:
  - Decompose `u_i` units greedily into blocks of `4` units (`60` min), adjusting the final one or two blocks to `3 + 3` (`45 + 45` min) or `4 + 2` (`60 + 30` min) or `3 + 2` (`45 + 30` min) so **no block is ever `1` unit (`15` min)** (for example: `5` units = `3 + 2` (`45m + 30m`); `6` units = `4 + 2` (`60m + 30m`); `7` units = `4 + 3` (`60m + 45m`); `9` units = `4 + 3 + 2` (`60m + 45m + 30m`)).
  - Reason text:
    - `WEAK`: `"Marked weak: extra practice time"`
    - `OK`: `"Marked OK: balanced study block"`

---

## 5. Step 3 — Deterministic Day Assignment (Spreading & End-of-Week Revision)
Rules enforced for every day `d in 0..6`:
1. **Rest days respected:** If `dayAvailableMinutes[d] === 0`, day `d` gets **0 tasks**.
2. **Daily available capacity respected:** Total duration of tasks assigned to day `d` **never exceeds `dayAvailableMinutes[d]`**.
3. **Topic spreading & per-day cap:** At most **2 blocks of the same topic** may be placed on the same day `d`. Preference is given to days that currently have `0` blocks of that topic, spreading each topic across different days of the week.
4. **Placement order:**
   - **Pass A (`STRONG` end-of-week revision blocks):** Placed first onto active days (`dayAvailableMinutes[d] >= 30`), scanning **from the end of the week backwards (`Sunday -> Monday`, `d = 6 down to 0`)**, choosing the latest active day with remaining capacity and `< 2` blocks of that topic (preferring `0` blocks of that topic on that day).
   - **Pass B (Core blocks for `WEAK`, then `OK`, then remaining `STRONG` blocks, round-robin across topics):**
     - For each block, candidate days `d in 0..6` with `remainingUnits[d] >= block.units` and `topicBlockCount[d][topicIndex] < 2` are scored deterministically by:
       1. `topicBlockCount[d][topicIndex]` ascending (`0` before `1` — spreads topic across distinct days),
       2. `remainingUnits[d]` descending (fills days with more open availability first),
       3. `d` ascending (`Monday` to `Sunday` tie-breaker).
     - If a `3`- or `4`-unit block cannot fit in any single day's remaining units without splitting, it is split into `2 + 2` (`30m + 30m`) and placed using the same deterministic rule.
5. **Final ordering:** Within each day `d = 0..6`, tasks are ordered by insertion sequence `orderIndex = 1..K`, and `scheduledDate` is computed as `weekStartDate + d days`.
