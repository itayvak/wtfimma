// Server-only.

/** A transaction as sent to the browser. */
export type Transaction = {
  id: number;
  accountId: number;
  /** The import it came from; null if it wasn't imported. */
  batchId: number | null;
  /** Calendar date, "YYYY-MM-DD". */
  date: string;
  /** As the bank sent it. Signed, in minor units of `currency`: negative is money out. */
  amount: number;
  /**
   * What counts instead of `amount`, if the user reduced it (such as when
   * others paid them back). Between 0 and `amount`; null if it isn't reduced.
   */
  adjustedAmount: number | null;
  currency: string;
  /** As the bank wrote it. */
  description: string;
  note: string | null;
  tagIds: number[];
  createdAt: string;
  updatedAt: string;
};

/** Some of the transactions that match a request, and how many match in all. */
export type TransactionPage = { transactions: Transaction[]; total: number };

/** A transaction with the original row it was imported from. */
export type TransactionDetail = Transaction & { raw: Record<string, string> | null };

export type TransactionRow = {
  id: number;
  account_id: number;
  batch_id: number | null;
  date: string;
  amount: string; // BIGINT comes back from pg as a string
  adjusted_amount: string | null;
  currency: string;
  description: string;
  note: string | null;
  tag_ids: number[];
  created_at: Date;
  updated_at: Date;
};

export const TRANSACTION_COLUMNS =
  `t.id, t.account_id, t.batch_id, t.date, t.amount, t.adjusted_amount, t.currency, t.description, t.note,
  t.created_at, t.updated_at,
  ARRAY(SELECT tt.tag_id FROM transaction_tags tt WHERE tt.transaction_id = t.id) AS tag_ids`;

export function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.account_id,
    batchId: row.batch_id,
    date: row.date,
    amount: Number(row.amount),
    adjustedAmount: row.adjusted_amount === null ? null : Number(row.adjusted_amount),
    currency: row.currency,
    description: row.description,
    note: row.note,
    tagIds: row.tag_ids,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
