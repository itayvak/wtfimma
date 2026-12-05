// Amounts are stored as integers in the currency's minor units (cents for USD,
// whole yen for JPY), so sums are exact. Shared by server and browser.

const digitsCache = new Map<string, number>();

/** How many decimal places the currency uses (2 for USD, 0 for JPY, 3 for KWD). */
export function minorDigits(currency: string): number {
  let digits = digitsCache.get(currency);
  if (digits === undefined) {
    digits =
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
    digitsCache.set(currency, digits);
  }
  return digits;
}

const DECIMAL_RE = /^([+-])?(\d+)(?:\.(\d+))?$/;

/**
 * Parses a plain decimal like "-45.50" or "1200" into minor units, without
 * going through floating point. Returns an error message for anything else.
 */
export function parseAmount(text: string, currency: string): number | { error: string } {
  const match = DECIMAL_RE.exec(text.trim());
  if (!match) return { error: `"${text}" is not an amount like -45.50 or 1200.` };
  const [, sign, whole, fraction = ""] = match;
  const digits = minorDigits(currency);
  if (fraction.length > digits) {
    return { error: `${currency} amounts have at most ${digits} decimal places, got "${text}".` };
  }
  // Digits as an integer string, so no floating point is involved.
  const minor = Number(whole + fraction.padEnd(digits, "0"));
  if (!Number.isSafeInteger(minor)) return { error: `"${text}" is too large.` };
  return sign === "-" ? -minor : minor;
}

/** Minor units as a plain decimal that parseAmount can read, e.g. (4550, "USD") → "45.50". */
export function toDecimal(amount: number, currency: string): string {
  const digits = minorDigits(currency);
  const text = String(Math.abs(amount)).padStart(digits + 1, "0");
  const whole = text.slice(0, text.length - digits);
  const sign = amount < 0 ? "-" : "";
  return digits ? `${sign}${whole}.${text.slice(-digits)}` : sign + whole;
}

/** Formats minor units for display, e.g. (-4550, "USD") → "-$45.50". */
export function formatAmount(amount: number, currency: string, locale?: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(
    amount / 10 ** minorDigits(currency),
  );
}
