import type { PlannerTopicLevel } from '@prisma/client';

export interface PlannerTopicInput {
  id: string;
  sortOrder: number;
  topicName: string;
  level: PlannerTopicLevel;
  note?: string | null;
}

export interface GeneratedPlanTask {
  topicId: string;
  topicName: string;
  level: PlannerTopicLevel;
  dayIndex: number; // 0 = Monday .. 6 = Sunday
  dateIst: string; // 'YYYY-MM-DD'
  sortOrder: number;
  durationMinutes: number; // 30, 45, or 60
  plannedMinutes: number;
  isRevision: boolean;
  reasonText: string;
}

const LEVEL_WEIGHT: Record<PlannerTopicLevel, number> = {
  WEAK: 3,
  OK: 2,
  STRONG: 1,
};

/**
 * Adds `days` to a YYYY-MM-DD date string deterministically in UTC calendar math.
 */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the Monday ('YYYY-MM-DD') of the week containing `dateIst` (where weeks run Monday..Sunday in IST).
 */
export function getMondayOfIstWeek(dateIst: string): string {
  const [y, m, d] = dateIst.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  const utcDay = dt.getUTCDay(); // 0 = Sunday, 1 = Monday .. 6 = Saturday
  const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  return addDaysYmd(dateIst, offsetToMonday);
}

export function getReasonText(level: PlannerTopicLevel, isRevision: boolean): string {
  if (level === 'WEAK') {
    return 'Marked weak: extra practice time';
  }
  if (level === 'OK') {
    return 'Marked OK: balanced study block';
  }
  return isRevision
    ? 'Marked strong: end-of-week revision'
    : 'Marked strong: consolidation practice';
}

/**
 * Decomposes `units` (where 1 unit = 15 minutes, units >= 2) into block sizes in units {2, 3, 4} (30, 45, 60 min).
 * When `maxBlocks` is provided and `units <= maxBlocks * 4`, chooses a decomposition with at most `maxBlocks` blocks
 * so all units fit within the available days' max-2-blocks-per-topic-per-day cap.
 */
export function decomposeUnitsToBlockMinutes(units: number, maxBlocks?: number): number[] {
  if (units <= 0) return [];
  if (units === 1) return [30]; // Fallback safety; callers only pass units >= 2

  // If maxBlocks is constrained (e.g. 6 units = 90m with maxBlocks=2 -> [60, 30] or [45, 45]; 5 units = 75m -> [45, 30])
  const blocks: number[] = [];
  let rem = units;
  while (rem > 0) {
    const remainingSlots = maxBlocks !== undefined ? maxBlocks - blocks.length : 999;
    if (rem === 2 || rem === 3 || rem === 4) {
      blocks.push(rem * 15);
      rem = 0;
    } else if (rem === 5) {
      blocks.push(45, 30);
      rem = 0;
    } else if (rem === 6) {
      blocks.push(45, 45);
      rem = 0;
    } else if (rem === 7) {
      blocks.push(60, 45);
      rem = 0;
    } else if (rem === 8 && remainingSlots <= 2) {
      blocks.push(60, 60);
      rem = 0;
    } else if (rem === 9 && remainingSlots <= 3) {
      blocks.push(45, 45, 45);
      rem = 0;
    } else if (rem === 10 && remainingSlots <= 3) {
      blocks.push(60, 45, 45);
      rem = 0;
    } else {
      blocks.push(60);
      rem -= 4;
    }
  }
  return blocks;
}

interface PendingBlock {
  topicId: string;
  topicName: string;
  level: PlannerTopicLevel;
  topicSortOrder: number;
  blockSeq: number;
  durationMinutes: number;
  isRevision: boolean;
  reasonText: string;
}

/**
 * Deterministic rules-based weekly plan generator (D-32b — No AI).
 * Same inputs ALWAYS produce the exact same task list.
 * When `todayIst` is provided and falls after a day in the week (`addDaysYmd(weekStartDate, d) < todayIst`),
 * that past day is ignored (`0` available minutes) and weekly minutes are divided only over today and remaining days.
 */
export function generateDeterministicWeeklyPlan(params: {
  weekStartDate: string; // Monday 'YYYY-MM-DD'
  dailyHours: [number, number, number, number, number, number, number]; // Mon..Sun 0..16
  topics: PlannerTopicInput[];
  todayIst?: string; // Current date in Asia/Kolkata IST ('YYYY-MM-DD')
}): GeneratedPlanTask[] {
  const { weekStartDate, dailyHours, topics, todayIst } = params;
  const dailyCapMinutes = dailyHours.map((h, d) => {
    const dayDateIst = addDaysYmd(weekStartDate, d);
    if (todayIst && dayDateIst < todayIst) {
      return 0; // Past days in the week are ignored
    }
    return Math.max(0, Math.floor(h)) * 60;
  });
  const totalAvailableMinutes = dailyCapMinutes.reduce((a, b) => a + b, 0);
  const totalUnits = Math.floor(totalAvailableMinutes / 15);

  if (totalUnits < 2 || topics.length === 0) {
    return [];
  }

  // Sort topics deterministically by sortOrder ASC, then id ASC
  const sortedTopics = [...topics].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
  );

  // Max topics that can each get at least one 30-min (2-unit) block AND fit within max 2 blocks/topic/day
  const activeDayCount = dailyCapMinutes.filter((m) => m >= 30).length;
  if (activeDayCount === 0) {
    return [];
  }

  // Each topic can take at most 2 blocks of 60 min per active day = 120 * activeDayCount minutes (8 * activeDayCount units)
  const maxUnitsPerTopic = activeDayCount * 8;

  // Step 1: Hamilton largest-remainder method in 15-minute units
  const totalWeight = sortedTopics.reduce((sum, t) => sum + LEVEL_WEIGHT[t.level], 0);
  const exactShares = sortedTopics.map((t) => (totalUnits * LEVEL_WEIGHT[t.level]) / totalWeight);

  // If we have enough units for every topic to get at least 2 units (30 min), give each topic a base of 2 units
  const allocatedUnits = new Array<number>(sortedTopics.length).fill(0);

  if (totalUnits >= sortedTopics.length * 2) {
    let usedUnits = 0;
    for (let i = 0; i < sortedTopics.length; i++) {
      const floored = Math.min(maxUnitsPerTopic, Math.max(2, Math.floor(exactShares[i]!)));
      allocatedUnits[i] = floored;
      usedUnits += floored;
    }

    // Adjust if minimum 2-unit guarantee pushed usedUnits over totalUnits
    while (usedUnits > totalUnits) {
      // Remove 1 unit from the topic with the highest allocatedUnits > 2 (lowest weight first, highest sortOrder first)
      let bestIdx = -1;
      for (let i = sortedTopics.length - 1; i >= 0; i--) {
        if (allocatedUnits[i]! > 2) {
          if (
            bestIdx === -1 ||
            allocatedUnits[i]! > allocatedUnits[bestIdx]! ||
            (allocatedUnits[i] === allocatedUnits[bestIdx] &&
              LEVEL_WEIGHT[sortedTopics[i]!.level] < LEVEL_WEIGHT[sortedTopics[bestIdx]!.level])
          ) {
            bestIdx = i;
          }
        }
      }
      if (bestIdx === -1) break;
      allocatedUnits[bestIdx]!--;
      usedUnits--;
    }

    // Distribute remaining units by largest remainder, then weight DESC, then sortOrder ASC
    let remainingUnits = totalUnits - usedUnits;
    const remainderOrder = sortedTopics
      .map((t, idx) => ({
        idx,
        remainder: exactShares[idx]! - Math.floor(exactShares[idx]!),
        weight: LEVEL_WEIGHT[t.level],
        sortOrder: t.sortOrder,
      }))
      .sort(
        (a, b) =>
          b.remainder - a.remainder ||
          b.weight - a.weight ||
          a.sortOrder - b.sortOrder,
      );

    let safety = 0;
    while (remainingUnits > 0 && safety < 1000) {
      safety++;
      let progressed = false;
      for (const item of remainderOrder) {
        if (remainingUnits <= 0) break;
        if (allocatedUnits[item.idx]! < maxUnitsPerTopic) {
          allocatedUnits[item.idx]!++;
          remainingUnits--;
          progressed = true;
        }
      }
      if (!progressed) break;
    }
  } else {
    // Fewer than 2 units per topic available: allocate 2-unit (30m) blocks to highest-priority topics
    const priorityOrder = sortedTopics
      .map((t, idx) => ({
        idx,
        weight: LEVEL_WEIGHT[t.level],
        sortOrder: t.sortOrder,
      }))
      .sort((a, b) => b.weight - a.weight || a.sortOrder - b.sortOrder);

    let rem = totalUnits;
    for (const item of priorityOrder) {
      if (rem < 2) break;
      allocatedUnits[item.idx] = 2;
      rem -= 2;
    }
  }

  // Step 2: Decompose each topic's allocated units into 30/45/60 minute blocks
  // Each topic can have at most 2 blocks per active day = 2 * activeDayCount blocks
  const maxBlocksPerTopic = activeDayCount * 2;
  const revisionBlocks: PendingBlock[] = [];
  const mainBlocks: PendingBlock[] = [];

  for (let i = 0; i < sortedTopics.length; i++) {
    const topic = sortedTopics[i]!;
    const units = allocatedUnits[i]!;
    if (units < 2) continue;

    if (topic.level === 'STRONG') {
      // Reserve one 30-min (2-unit) block for end-of-week revision if possible
      if (units === 2 || units === 3) {
        revisionBlocks.push({
          topicId: topic.id,
          topicName: topic.topicName,
          level: topic.level,
          topicSortOrder: topic.sortOrder,
          blockSeq: 0,
          durationMinutes: units * 15,
          isRevision: true,
          reasonText: getReasonText('STRONG', true),
        });
      } else {
        // units >= 4: 1 revision block of 30m + remaining units >= 2 decomposed as consolidation
        const mainMinutes = decomposeUnitsToBlockMinutes(
          units - 2,
          Math.max(1, maxBlocksPerTopic - 1),
        );
        mainMinutes.forEach((dur, seq) => {
          mainBlocks.push({
            topicId: topic.id,
            topicName: topic.topicName,
            level: topic.level,
            topicSortOrder: topic.sortOrder,
            blockSeq: seq,
            durationMinutes: dur,
            isRevision: false,
            reasonText: getReasonText('STRONG', false),
          });
        });
        revisionBlocks.push({
          topicId: topic.id,
          topicName: topic.topicName,
          level: topic.level,
          topicSortOrder: topic.sortOrder,
          blockSeq: mainMinutes.length,
          durationMinutes: 30,
          isRevision: true,
          reasonText: getReasonText('STRONG', true),
        });
      }
    } else {
      const durations = decomposeUnitsToBlockMinutes(units, maxBlocksPerTopic);
      durations.forEach((dur, seq) => {
        mainBlocks.push({
          topicId: topic.id,
          topicName: topic.topicName,
          level: topic.level,
          topicSortOrder: topic.sortOrder,
          blockSeq: seq,
          durationMinutes: dur,
          isRevision: false,
          reasonText: getReasonText(topic.level, false),
        });
      });
    }
  }

  // Step 3: Place blocks across days Mon(0)..Sun(6) respecting:
  // - Never exceed dailyCapMinutes[d] (0 tasks on rest day where dailyCapMinutes[d] === 0)
  // - At most 2 blocks of the same topic on the same day
  // - End-of-week revision blocks for STRONG topics placed near the end of the week (searching from Sunday backwards)
  const dayRemaining = [...dailyCapMinutes];
  const dayTasks: PendingBlock[][] = [[], [], [], [], [], [], []];
  const topicBlocksOnDay = new Map<string, number>(); // `${dayIndex}:${topicId}` -> count

  const getTopicDayCount = (dayIndex: number, topicId: string): number =>
    topicBlocksOnDay.get(`${dayIndex}:${topicId}`) ?? 0;

  const placeBlockOnDay = (dayIndex: number, block: PendingBlock, fitDuration: number) => {
    const key = `${dayIndex}:${block.topicId}`;
    topicBlocksOnDay.set(key, getTopicDayCount(dayIndex, block.topicId) + 1);
    dayRemaining[dayIndex]! -= fitDuration;
    dayTasks[dayIndex]!.push({
      ...block,
      durationMinutes: fitDuration,
    });
  };

  // 3A. Place STRONG revision blocks near the end of the week (Sunday=6 down to Monday=0)
  // Prefer the latest active day that has capacity and fewest revision blocks so far
  revisionBlocks.sort((a, b) => a.topicSortOrder - b.topicSortOrder);
  for (const rev of revisionBlocks) {
    let chosenDay = -1;
    // Try late-week days first (Sun=6 down to Thu=3, then Wed=2..Mon=0)
    for (let d = 6; d >= 0; d--) {
      if (
        dayRemaining[d]! >= rev.durationMinutes &&
        getTopicDayCount(d, rev.topicId) < 2
      ) {
        chosenDay = d;
        break;
      }
    }
    if (chosenDay !== -1) {
      placeBlockOnDay(chosenDay, rev, rev.durationMinutes);
    } else {
      // Fallback: if a day has >= 30m remaining and topic count < 2
      for (let d = 6; d >= 0; d--) {
        if (dayRemaining[d]! >= 30 && getTopicDayCount(d, rev.topicId) < 2) {
          placeBlockOnDay(d, rev, 30);
          break;
        }
      }
    }
  }

  // 3B. Interleave main blocks round-robin across topics (WEAK first, then OK, then STRONG)
  // so every topic is spread across different days before a second block lands on the same day.
  mainBlocks.sort(
    (a, b) =>
      a.blockSeq - b.blockSeq ||
      LEVEL_WEIGHT[b.level] - LEVEL_WEIGHT[a.level] ||
      a.topicSortOrder - b.topicSortOrder,
  );

  for (const block of mainBlocks) {
    // Candidate days with capacity >= block.durationMinutes and topic count < 2
    // Prefer: (1) 0 existing blocks of this topic on day d (spread across days),
    //         (2) highest remaining minutes on day d,
    //         (3) earliest dayIndex d.
    let bestDay = -1;
    let bestTopicCount = 99;
    let bestRemaining = -1;

    for (let d = 0; d < 7; d++) {
      const tCount = getTopicDayCount(d, block.topicId);
      if (tCount >= 2) continue;
      if (dayRemaining[d]! < block.durationMinutes) continue;

      if (
        tCount < bestTopicCount ||
        (tCount === bestTopicCount && dayRemaining[d]! > bestRemaining)
      ) {
        bestDay = d;
        bestTopicCount = tCount;
        bestRemaining = dayRemaining[d]!;
      }
    }

    if (bestDay !== -1) {
      placeBlockOnDay(bestDay, block, block.durationMinutes);
      continue;
    }

    // If a 45m or 60m block couldn't fit intact because remaining capacity is fragmented across days
    // (e.g., two days each have 30m remaining), split or fit the block across available days with topicCount < 2
    let remMinutes = block.durationMinutes;
    for (const chunk of [45, 30]) {
      while (remMinutes >= 30) {
        const tryDur = remMinutes >= chunk ? chunk : 30;
        // Avoid leaving a 15-minute orphan if we can split 60 into 30+30
        if (remMinutes === 60 && tryDur === 45) break;
        let shrinkDay = -1;
        let shrinkCount = 99;
        let shrinkRem = -1;
        for (let d = 0; d < 7; d++) {
          const tCount = getTopicDayCount(d, block.topicId);
          if (tCount >= 2) continue;
          if (dayRemaining[d]! < tryDur) continue;
          if (
            tCount < shrinkCount ||
            (tCount === shrinkCount && dayRemaining[d]! > shrinkRem)
          ) {
            shrinkDay = d;
            shrinkCount = tCount;
            shrinkRem = dayRemaining[d]!;
          }
        }
        if (shrinkDay !== -1) {
          placeBlockOnDay(shrinkDay, block, tryDur);
          remMinutes -= tryDur;
        } else {
          break;
        }
      }
    }

    // Final absorption pass: if 15 or 30 minutes remain, first try expanding an existing block of the same topic
    // up to 60m on a day with remaining capacity; if still remaining, place a 30m block on any day with >=30m and topicCount < 2,
    // or expand any existing non-revision block < 60m on a day with remaining capacity so zero weekly minutes are wasted.
    if (remMinutes > 0) {
      for (let d = 0; d < 7 && remMinutes > 0; d++) {
        if (dayRemaining[d]! < 15) continue;
        for (const existing of dayTasks[d]!) {
          if (existing.topicId === block.topicId && !existing.isRevision && existing.durationMinutes < 60) {
            const canAdd = Math.min(60 - existing.durationMinutes, dayRemaining[d]!, remMinutes);
            if (canAdd >= 15 && canAdd % 15 === 0) {
              existing.durationMinutes += canAdd;
              dayRemaining[d]! -= canAdd;
              remMinutes -= canAdd;
            }
          }
        }
      }
      for (let d = 0; d < 7 && remMinutes > 0; d++) {
        if (dayRemaining[d]! < 15) continue;
        for (const existing of dayTasks[d]!) {
          if (!existing.isRevision && existing.durationMinutes < 60) {
            const canAdd = Math.min(60 - existing.durationMinutes, dayRemaining[d]!, remMinutes);
            if (canAdd >= 15 && canAdd % 15 === 0) {
              existing.durationMinutes += canAdd;
              dayRemaining[d]! -= canAdd;
              remMinutes -= canAdd;
            }
          }
        }
      }
    }
  }

  // Step 4: Order tasks within each day deterministically:
  // Non-revision blocks before revision blocks, then WEAK -> OK -> STRONG, then topicSortOrder ASC, then blockSeq ASC
  const output: GeneratedPlanTask[] = [];
  for (let d = 0; d < 7; d++) {
    const dateIst = addDaysYmd(weekStartDate, d);
    const list = dayTasks[d]!;
    list.sort(
      (a, b) =>
        Number(a.isRevision) - Number(b.isRevision) ||
        LEVEL_WEIGHT[b.level] - LEVEL_WEIGHT[a.level] ||
        a.topicSortOrder - b.topicSortOrder ||
        a.blockSeq - b.blockSeq,
    );
    list.forEach((b, idx) => {
      output.push({
        topicId: b.topicId,
        topicName: b.topicName,
        level: b.level,
        dayIndex: d,
        dateIst,
        sortOrder: idx + 1,
        durationMinutes: b.durationMinutes,
        plannedMinutes: b.durationMinutes,
        isRevision: b.isRevision,
        reasonText: b.reasonText,
      });
    });
  }

  return output;
}
