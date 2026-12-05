// Display formatting shared by the browser and server. Amounts: see money.ts.

const currencyNames = new Intl.DisplayNames("en", { type: "currency" });

/** "USD" → "USD – US Dollar". */
export function formatCurrency(code: string): string {
  return `${code} – ${currencyNames.of(code)}`;
}

/** For sorting things by name, ignoring case. */
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** (1, "row") → "1 row", (1200, "row") → "1,200 rows". */
export function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

/** A timestamp → "Mar 1, 2026, 2:30 PM" in the viewer's locale and time zone. */
export function formatDateTime(timestamp: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(timestamp),
  );
}

/** "2026-03-01" → "Mar 1, 2026" in the viewer's locale, without time-zone shifts. */
export function formatDate(date: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** The first and last date as "Mar 1, 2026 – Mar 31, 2026", or one date if they're the same. */
export function formatPeriod(start: string | null, end: string | null): string {
  if (!start || !end) return "";
  return start === end ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`;
}

/** "2026-03" → "March 2026" in the viewer's locale, without time-zone shifts. */
export function formatMonth(month: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

/** 0.256 → "26%". Shares that would round to 0% are "<1%". */
export function formatPercent(share: number, locale?: string): string {
  const format = new Intl.NumberFormat(locale, { style: "percent" });
  return share > 0 && share < 0.005 ? `<${format.format(0.01)}` : format.format(share);
}
