import type { DateRange } from "anvilui";

// Date ranges in URLs, as `?dates=2026-11-05/2026-12-05` (both days included)
// or `?dates=all`. Used in the browser and on the server.

/** Whether this is a real day as `"YYYY-MM-DD"`. Rejects ones like 2026-02-30. */
export function isDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

/**
 * A `?dates=` value: the range, null for "all", or undefined when it's missing
 * or can't be read.
 */
export function parseDateRange(param: unknown): DateRange | null | undefined {
  if (param === "all") return null;
  if (typeof param !== "string") return undefined;
  const [start, end, ...rest] = param.split("/");
  if (rest.length || !isDate(start) || !isDate(end) || start > end) return undefined;
  return { start, end };
}

export const formatDateRangeParam = (range: DateRange | null) =>
  range ? `${range.start}/${range.end}` : "all";

/** A local date as `"YYYY-MM-DD"`. */
const toDateString = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");

/** From this day last month (or that month's last day, if it's shorter) to today. */
export function lastMonth(today = new Date()): DateRange {
  const year = today.getFullYear();
  const month = today.getMonth() - 1;
  // Day 0 of the next month is this month's last day
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const start = new Date(year, month, Math.min(today.getDate(), daysInMonth));
  return { start: toDateString(start), end: toDateString(today) };
}

/** The whole of a `"YYYY-MM"` month. */
export function monthRange(month: string): DateRange {
  const [year, m] = month.split("-").map(Number);
  const lastDay = new Date(year, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}` };
}

/** The `"YYYY-MM"` month before this one, e.g. "2026-01" → "2025-12". */
export function previousMonth(month: string): string {
  const [year, m] = month.split("-").map(Number);
  // Months are 0-based, so m - 2 is the month before
  return new Date(Date.UTC(year, m - 2, 1)).toISOString().slice(0, 7);
}

/** This month in the viewer's time zone, as `"YYYY-MM"`. */
export const currentMonth = (today = new Date()) => toDateString(today).slice(0, 7);
