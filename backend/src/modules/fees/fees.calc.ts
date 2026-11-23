import { ErrorCode, badRequest } from '../../lib/errors.js';

export type InstalmentDerivedStatus = 'PAID' | 'PARTIAL' | 'DUE' | 'OVERDUE';

/**
 * Splits `totalFeePaise` into `instalmentCount` monthly parts in integer paise.
 * Any leftover paise goes to the FIRST instalment (D-31a).
 * The sum of returned instalments always equals `totalFeePaise`.
 */
export function splitInstalmentsPaise(
  totalFeePaise: number,
  instalmentCount: number,
): number[] {
  if (!Number.isInteger(totalFeePaise) || totalFeePaise <= 0) {
    throw badRequest(ErrorCode.VALIDATION_ERROR, 'Total fee in paise must be a positive integer.');
  }
  if (!Number.isInteger(instalmentCount) || instalmentCount < 1 || instalmentCount > 60) {
    throw badRequest(
      ErrorCode.VALIDATION_ERROR,
      'Number of monthly instalments must be an integer between 1 and 60.',
    );
  }
  const base = Math.floor(totalFeePaise / instalmentCount);
  if (base <= 0) {
    throw badRequest(
      ErrorCode.VALIDATION_ERROR,
      'Total fee in paise must be at least equal to the number of instalments.',
    );
  }
  const remainder = totalFeePaise - base * instalmentCount;
  const parts: number[] = [];
  for (let i = 0; i < instalmentCount; i++) {
    parts.push(i === 0 ? base + remainder : base);
  }
  return parts;
}

/**
 * Generates monthly due dates (`YYYY-MM-DD`) starting from `startMonth` (`YYYY-MM`)
 * on `dueDayOfMonth` (`1..28`).
 */
export function buildMonthlyDueDates(
  startMonth: string,
  instalmentCount: number,
  dueDayOfMonth: number,
): string[] {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(startMonth.trim());
  if (!m) {
    throw badRequest(ErrorCode.VALIDATION_ERROR, 'startMonth must be in YYYY-MM format.');
  }
  if (!Number.isInteger(dueDayOfMonth) || dueDayOfMonth < 1 || dueDayOfMonth > 28) {
    throw badRequest(ErrorCode.VALIDATION_ERROR, 'dueDayOfMonth must be between 1 and 28.');
  }
  const startYear = Number(m[1]);
  const startMonthIndex = Number(m[2]) - 1; // 0..11
  const dayStr = String(dueDayOfMonth).padStart(2, '0');

  const dates: string[] = [];
  for (let i = 0; i < instalmentCount; i++) {
    const totalMonths = startMonthIndex + i;
    const year = startYear + Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    dates.push(`${year}-${String(month).padStart(2, '0')}-${dayStr}`);
  }
  return dates;
}

/**
 * Computes Indian Financial Year label (April to March), e.g. `2026-27`,
 * from an IST date string `YYYY-MM-DD`.
 */
export function computeFinancialYear(dateIst: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIst.trim());
  if (!m) {
    throw badRequest(ErrorCode.VALIDATION_ERROR, 'Invalid date format (expected YYYY-MM-DD).');
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const fyStart = month >= 4 ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  return `${fyStart}-${fyEndShort}`;
}

/**
 * Formats sequential receipt number: `CP/2026-27/0001` (D-31c).
 */
export function formatReceiptNumber(financialYear: string, sequenceNumber: number): string {
  return `CP/${financialYear}/${String(sequenceNumber).padStart(4, '0')}`;
}

/**
 * Derives instalment status on the server (D-31b):
 * - Fully paid (`paidPaise >= amountPaise`) => `PAID`
 * - Due date has passed in institute time zone (`dueDate < todayIst`) and not fully paid => `OVERDUE`
 * - Partially paid (`paidPaise > 0`) and not overdue => `PARTIAL`
 * - Otherwise => `DUE`
 */
export function deriveInstalmentStatus(params: {
  amountPaise: number;
  paidPaise: number;
  dueDate: string;
  todayIst: string;
}): InstalmentDerivedStatus {
  if (params.paidPaise >= params.amountPaise) {
    return 'PAID';
  }
  if (params.dueDate < params.todayIst) {
    return 'OVERDUE';
  }
  if (params.paidPaise > 0) {
    return 'PARTIAL';
  }
  return 'DUE';
}

/**
 * Allocates `amountPaise` across instalments sorted oldest first (`instalmentNumber ASC`).
 */
export function allocateToOldestInstalments(params: {
  amountPaise: number;
  instalments: Array<{
    id: string;
    instalmentNumber: number;
    amountPaise: number;
    paidPaise: number;
  }>;
}): Array<{ instalmentId: string; allocatedPaise: number }> {
  const sorted = [...params.instalments].sort((a, b) => a.instalmentNumber - b.instalmentNumber);
  let remaining = params.amountPaise;
  const allocations: Array<{ instalmentId: string; allocatedPaise: number }> = [];

  for (const inst of sorted) {
    if (remaining <= 0) break;
    const unpaid = Math.max(0, inst.amountPaise - inst.paidPaise);
    if (unpaid <= 0) continue;
    const alloc = Math.min(remaining, unpaid);
    allocations.push({ instalmentId: inst.id, allocatedPaise: alloc });
    remaining -= alloc;
  }

  return allocations;
}

/**
 * Whole-day difference `dateA - dateB` for two `YYYY-MM-DD` strings.
 */
export function diffDaysYmd(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00Z`).getTime();
  const b = new Date(`${dateB}T00:00:00Z`).getTime();
  return Math.round((a - b) / 86_400_000);
}

/**
 * Determines whether the BullMQ reminder job should generate an in-app reminder
 * on `todayIst` for an unpaid instalment due on `dueDateIst` (D-25):
 * - 5 days before due date (`daysDelta === -5`) -> `BEFORE_5_DAYS`
 * - On the due date (`daysDelta === 0`) -> `ON_DUE_DATE`
 * - Every 7 days while overdue (`daysDelta > 0 && daysDelta % 7 === 0`) -> `OVERDUE_DAY_<N>`
 */
export function evaluateReminderSchedule(
  dueDateIst: string,
  todayIst: string,
): { shouldCreate: boolean; triggerKind: string | null; daysDelta: number } {
  const daysDelta = diffDaysYmd(todayIst, dueDateIst);
  if (daysDelta === -5) {
    return { shouldCreate: true, triggerKind: 'BEFORE_5_DAYS', daysDelta };
  }
  if (daysDelta === 0) {
    return { shouldCreate: true, triggerKind: 'ON_DUE_DATE', daysDelta };
  }
  if (daysDelta > 0 && daysDelta % 7 === 0) {
    return { shouldCreate: true, triggerKind: `OVERDUE_DAY_${daysDelta}`, daysDelta };
  }
  return { shouldCreate: false, triggerKind: null, daysDelta };
}
