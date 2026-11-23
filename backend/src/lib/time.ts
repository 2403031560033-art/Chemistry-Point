/**
 * Institute timezone helpers (Asia/Kolkata, UTC+05:30).
 * All timestamps are stored in PostgreSQL as TIMESTAMPTZ (UTC) and formatted/interpreted in IST (+05:30).
 */
export const IST_OFFSET_MINUTES = 330; // +05:30
export const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60_000;

/**
 * Given a reference UTC Date, return the UTC start and end of that calendar day in Asia/Kolkata (IST),
 * or an offset number of days from that IST calendar day (e.g. offsetDays = 1 for Tomorrow in IST).
 */
export function getIstDayBoundsUtc(referenceUtc: Date = new Date(), offsetDays = 0): {
  istDate: string;
  startUtc: Date;
  endUtc: Date;
} {
  const istShifted = new Date(referenceUtc.getTime() + IST_OFFSET_MS + offsetDays * 86_400_000);
  const year = istShifted.getUTCFullYear();
  const month = istShifted.getUTCMonth();
  const day = istShifted.getUTCDate();

  const startIstMidnightUtcMs = Date.UTC(year, month, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endIstMidnightUtcMs = startIstMidnightUtcMs + 86_400_000;
  const istDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return {
    istDate,
    startUtc: new Date(startIstMidnightUtcMs),
    endUtc: new Date(endIstMidnightUtcMs),
  };
}

/**
 * Parse either an ISO-8601 timestamp string (with offset or Z) OR an IST date + time pair ("YYYY-MM-DD", "HH:mm")
 * into a UTC Date.
 */
export function parseClassInstantUtc(input: string): Date {
  const trimmed = input.trim();
  // If no timezone designator is present on a YYYY-MM-DDTHH:mm string, interpret it in Asia/Kolkata (+05:30)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const withOffset = `${trimmed.length === 16 ? `${trimmed}:00` : trimmed}+05:30`;
    const d = new Date(withOffset);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const d = new Date(trimmed);
  return d;
}

/** Format a UTC Date into an IST "YYYY-MM-DDTHH:mm" string for datetime-local inputs. */
export function formatIstDateTimeLocal(utc: Date): string {
  const ist = new Date(utc.getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 16);
}

/** Return the "YYYY-MM-DD" calendar date in Asia/Kolkata (IST) for a given UTC Date. */
export function getIstDateString(referenceUtc: Date = new Date()): string {
  return getIstDayBoundsUtc(referenceUtc).istDate;
}
