// Shared by the forms (as input constraints) and the API (as the final check).

export const USERNAME_PATTERN = "[A-Za-z0-9_.\\-]{3,32}";
export const PASSWORD_MIN_LENGTH = 8;

const usernameRe = new RegExp(`^${USERNAME_PATTERN}$`);
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateUsername(value: unknown): string | null {
  if (typeof value !== "string" || !usernameRe.test(value)) {
    return "Username must be 3–32 characters: letters, numbers, dots, dashes or underscores.";
  }
  return null;
}

export function validateEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 254 || !emailRe.test(value)) {
    return "Enter a valid email address.";
  }
  return null;
}

export const ACCOUNT_NAME_MAX_LENGTH = 64;
export const NOTE_MAX_LENGTH = 2000;
export const TAG_NAME_MAX_LENGTH = 40;
export const TAG_MAX_RULES = 50;
export const TAG_MAX_CONDITIONS = 10;
export const TAG_MAX_CONDITION_VALUES = 20;
export const TAG_CONDITION_TEXT_MAX_LENGTH = 1000;
/** A plain number like -45.50. */
export const TAG_CONDITION_AMOUNT_PATTERN = "-?[0-9]{1,12}([.][0-9]{1,4})?";

export const TAG_CONDITION_TYPES = [
  "descriptionIncludes",
  "descriptionEquals",
  "amountAbove",
  "amountBelow",
  "amountEquals",
] as const;
export type TagConditionType = (typeof TAG_CONDITION_TYPES)[number];

export const isAmountCondition = (type: TagConditionType) => type.startsWith("amount");

/**
 * Compares a transaction's description (ignoring case) or amount to values.
 * Description conditions match if any of their values does. Amount conditions
 * have exactly one value, a decimal like "-45.50", negative for money out,
 * compared in the transaction's own currency. Above and below exclude the
 * amount itself.
 */
export type TagCondition = { type: TagConditionType; values: string[] };
/** Matches transactions that match all of its conditions. A tag needs any one of its rules to match. */
export type TagRule = { conditions: TagCondition[] };
export const IMPORT_SCRIPT_MAX_LENGTH = 100_000;

export function validateAccountName(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Give the account a name.";
  if (value.trim().length > ACCOUNT_NAME_MAX_LENGTH) {
    return `Account name must be at most ${ACCOUNT_NAME_MAX_LENGTH} characters.`;
  }
  return null;
}

/** The ISO 4217 codes this runtime knows, like "USD", in alphabetical order. */
export const CURRENCY_CODES: readonly string[] = Intl.supportedValuesOf("currency");

const currencySet = new Set(CURRENCY_CODES);

export function isCurrency(value: unknown): value is string {
  return typeof value === "string" && currencySet.has(value);
}

export function validateCurrency(value: unknown): string | null {
  return isCurrency(value) ? null : "Currency must be a 3-letter code like USD or EUR.";
}

export function validateImportScript(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "The import script can't be empty.";
  if (value.length > IMPORT_SCRIPT_MAX_LENGTH) {
    return `The import script must be at most ${IMPORT_SCRIPT_MAX_LENGTH.toLocaleString("en")} characters.`;
  }
  return null;
}

export function validateTagName(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Give the tag a name.";
  if (value.trim().length > TAG_NAME_MAX_LENGTH) {
    return `Tag name must be at most ${TAG_NAME_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateTagColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/.test(value)
    ? null
    : "Tag color must be like #1e88e5, in lowercase.";
}

const conditionAmountRe = new RegExp(`^${TAG_CONDITION_AMOUNT_PATTERN}$`);

function validateTagCondition(condition: Partial<TagCondition> | null): string | null {
  const type = condition?.type;
  const values: unknown = condition?.values;
  if (!type || !TAG_CONDITION_TYPES.includes(type)) {
    return `Condition types must be one of: ${TAG_CONDITION_TYPES.join(", ")}.`;
  }
  if (!Array.isArray(values) || values.length === 0) return "Each condition needs a value.";
  if (isAmountCondition(type) && values.length > 1) {
    return "An amount condition can only have one amount.";
  }
  if (values.length > TAG_MAX_CONDITION_VALUES) {
    return `A condition can have at most ${TAG_MAX_CONDITION_VALUES} values.`;
  }
  for (const value of values as unknown[]) {
    // Empty text would be included in every description.
    if (typeof value !== "string" || !value.trim()) return "Each condition needs a value.";
    if (isAmountCondition(type)) {
      if (!conditionAmountRe.test(value.trim())) return `"${value}" isn't an amount like -45.50.`;
    } else if (value.length > TAG_CONDITION_TEXT_MAX_LENGTH) {
      return `A condition's text must be at most ${TAG_CONDITION_TEXT_MAX_LENGTH} characters.`;
    }
  }
  return null;
}

export function validateTagRules(value: unknown): string | null {
  if (!Array.isArray(value)) return "Rules must be a list.";
  if (value.length > TAG_MAX_RULES) return `A tag can have at most ${TAG_MAX_RULES} rules.`;
  for (const rule of value as (Partial<TagRule> | null)[]) {
    const conditions: unknown = rule?.conditions;
    // Without conditions, a rule would match everything.
    if (!Array.isArray(conditions) || conditions.length === 0) {
      return "Each rule needs at least one condition.";
    }
    if (conditions.length > TAG_MAX_CONDITIONS) {
      return `A rule can have at most ${TAG_MAX_CONDITIONS} conditions.`;
    }
    for (const condition of conditions as (Partial<TagCondition> | null)[]) {
      const message = validateTagCondition(condition);
      if (message) return message;
    }
  }
  return null;
}

export function validateNote(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") return "Note must be text.";
  if (value.length > NOTE_MAX_LENGTH) return `Note must be at most ${NOTE_MAX_LENGTH} characters.`;
  return null;
}

/** Both amounts are in minor units. They can be the same, which means it isn't reduced. */
export function validateAdjustedAmount(value: unknown, original: number): string | null {
  return Number.isSafeInteger(value) &&
    (value as number) >= Math.min(original, 0) &&
    (value as number) <= Math.max(original, 0)
    ? null
    : "The new amount must be between 0 and the original amount.";
}

export function validatePassword(value: unknown): string | null {
  if (typeof value !== "string" || value.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (value.length > 256) return "Password is too long.";
  return null;
}
