/**
 * What was spent in one month, in one currency, on one tag. Only includes
 * months, currencies and tags with spending.
 */
export type TagSpending = {
  /** "YYYY-MM" */
  month: string;
  currency: string;
  /** null for transactions without tags. */
  tag: { id: number; name: string; color: string } | null;
  /** In minor units of `currency`. Always positive. */
  amount: number;
};

/** The same spending, counted in two ways. Both have the same totals. */
export type Spending = {
  /** Sub-tags count towards their top-level tag. */
  topLevel: TagSpending[];
  /** Sub-tags are separate, and aren't included in their top-level tag. */
  separate: TagSpending[];
};
