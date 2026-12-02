/** Date helpers. The engine never reads the clock; callers pass a Date. */

const DR_OFFSET_MS = -4 * 60 * 60 * 1000; // America/Santo_Domingo is UTC-4 all year (no DST)

const p2 = (n: number) => String(n).padStart(2, "0");

/** "2026-12-01" -> "01-12-2026" (XSD FechaValidationType). */
export function isoToDgii(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new RangeError(`bad ISO date: ${iso}`);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** "01-12-2026" -> "2026-12-01". */
export function dgiiToIso(d: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(d);
  if (!m) throw new RangeError(`bad DGII date: ${d}`);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Instant -> "dd-MM-yyyy HH:mm:ss" in Dominican time (XSD DateTimeValidationType). */
export function formatDgiiDateTime(d: Date): string {
  const t = new Date(d.getTime() + DR_OFFSET_MS);
  return `${p2(t.getUTCDate())}-${p2(t.getUTCMonth() + 1)}-${t.getUTCFullYear()} ${p2(t.getUTCHours())}:${p2(t.getUTCMinutes())}:${p2(t.getUTCSeconds())}`;
}

export function parseDgiiDateTime(s: string): Date {
  const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
  if (!m) throw new RangeError(`bad DGII date-time: ${s}`);
  const ms = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])) - DR_OFFSET_MS;
  return new Date(ms);
}

/**
 * Instant -> ISO calendar date in Dominican time ("2026-12-01"). Use this for FechaEmision, never
 * toISOString(): at 20:00 in Santo Domingo the UTC date is already the next day (Step 3 bug, regression test).
 */
export function drIsoDate(d: Date): string {
  const t = new Date(d.getTime() + DR_OFFSET_MS);
  return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`;
}
