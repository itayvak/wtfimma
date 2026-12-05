import { ApiError } from "./api";
import { query } from "./db";

// Server-only.

/** An account as sent to the browser. */
export type Account = {
  id: number;
  name: string;
  /** Only a fallback, for imported rows that don't have their own currency. */
  currency: string;
  /** JavaScript that reads this account's files (see import-runtime.ts). */
  importScript: string;
  transactionCount: number;
  createdAt: string;
};

export type AccountRow = {
  id: number;
  user_id: number;
  name: string;
  currency: string;
  import_script: string;
  transaction_count: number;
  created_at: Date;
};

/** For queries on `accounts` without an alias, including RETURNING. */
export const ACCOUNT_COLUMNS = `id, user_id, name, currency, import_script, created_at,
  (SELECT count(*)::int FROM transactions t WHERE t.account_id = accounts.id) AS transaction_count`;

export function toAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    importScript: row.import_script,
    transactionCount: row.transaction_count,
    createdAt: row.created_at.toISOString(),
  };
}

export const DUPLICATE_ACCOUNT_MESSAGE = "You already have an account with this name.";

/** The user's account with this id, or a 404 (also when it belongs to someone else). */
export async function getOwnedAccount(userId: number, accountId: unknown): Promise<AccountRow> {
  if (typeof accountId !== "number" || !Number.isInteger(accountId) || accountId <= 0) {
    throw new ApiError(404, "Account not found.");
  }
  const { rows } = await query<AccountRow>(
    `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id = $1 AND user_id = $2`,
    [accountId, userId],
  );
  if (!rows[0]) throw new ApiError(404, "Account not found.");
  return rows[0];
}
