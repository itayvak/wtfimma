import { createHash } from "node:crypto";
import { ApiError } from "./api";
import type { AccountRow } from "./accounts";
import { query, transaction } from "./db";
import type { ScriptTransaction } from "./import-runtime";
import { parseAmount } from "./money";
import { autoTagBatch } from "./tags";
import { isCurrency } from "./validation";

// Server-only. The browser turns a file into transactions by running the
// account's import script (see import-runner.ts), then sends them here twice:
//   1. previewImport: check them and report which are new, already imported or
//      invalid. Nothing is saved.
//   2. commitImport: check them again and save the batch and its new
//      transactions in one database transaction, so an import is all or nothing.
// Deleting a batch (ON DELETE CASCADE) undoes the import.
//
// Scripts can return anything, so nothing they send is trusted.

export const MAX_IMPORT_ROWS = 10_000;
/** Body size limit for the import routes. Each transaction includes its original row. */
export const IMPORT_BODY_LIMIT = "20mb";

/** One valid transaction, before it is saved. */
export type ImportRow = {
  /** Its position in the script's output, from 1. */
  number: number;
  date: string;
  amount: number;
  currency: string;
  description: string;
  /** The original row, if the script included it. */
  raw: Record<string, string> | null;
};

/** A transaction that can't be imported, with its values as the script sent them. */
export type ImportRowError = {
  number: number;
  error: string;
  date: string;
  amount: string;
  description: string;
};

type ReadResult = { rows: ImportRow[]; errors: ImportRowError[] };

// --- Checking the script's output --------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DESCRIPTION_MAX_LENGTH = 1000;

function isValidDate(text: string) {
  if (!DATE_RE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** Trimmed text, or "" for anything else. Postgres can't store NUL characters. */
const toText = (value: unknown) =>
  typeof value === "string" ? value.replace(/\0/g, "").trim() : "";

function readRaw(value: unknown): Record<string, string> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value).map(([key, cell]) => [toText(key), toText(cell)]));
}

function readTransactions(items: unknown[], defaultCurrency: string): ReadResult {
  const rows: ImportRow[] = [];
  const errors: ImportRowError[] = [];
  for (const [i, value] of items.entries()) {
    const item = (value ?? {}) as Partial<Record<keyof ScriptTransaction, unknown>>;
    const number = i + 1;
    const date = toText(item.date);
    const amountText = toText(item.amount);
    const description = toText(item.description).replace(/\s+/g, " ");
    const currency = toText(item.currency).toUpperCase() || defaultCurrency;
    const fail = (error: string) =>
      errors.push({ number, error, date, amount: amountText, description });

    // Found by the Transaction class, which knows the original values.
    const scriptError = toText(item.error);
    if (scriptError) {
      fail(scriptError);
      continue;
    }
    if (!isValidDate(date)) {
      fail(`"${date}" is not a date in YYYY-MM-DD format.`);
      continue;
    }
    if (!isCurrency(currency)) {
      fail(`"${currency}" is not a currency code.`);
      continue;
    }
    const amount = parseAmount(amountText, currency);
    if (typeof amount !== "number") {
      fail(amount.error);
      continue;
    }
    if (!description) {
      fail("The description is empty.");
      continue;
    }
    if (description.length > DESCRIPTION_MAX_LENGTH) {
      fail(`The description is longer than ${DESCRIPTION_MAX_LENGTH} characters.`);
      continue;
    }
    rows.push({ number, date, amount, currency, description, raw: readRaw(item.raw) });
  }
  return { rows, errors };
}

// --- Duplicate detection -----------------------------------------------------
//
// Bank exports overlap, so the same transaction arrives in several files. Each
// row gets a fingerprint of its date, amount, currency and description, plus
// how many identical rows came before it in the same file. That way two real
// 4.50 coffees on one day stay two transactions, while importing an
// overlapping export again still matches them one to one. The database keeps
// fingerprints unique per account.

type FingerprintedRow = ImportRow & { fingerprint: string };

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function withFingerprints(rows: ImportRow[]): FingerprintedRow[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const key = JSON.stringify([row.date, row.amount, row.currency, row.description.toLowerCase()]);
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return { ...row, fingerprint: sha256(`${key}#${occurrence}`) };
  });
}

async function existingFingerprints(accountId: number, rows: FingerprintedRow[]) {
  const { rows: found } = await query<{ fingerprint: string }>(
    "SELECT fingerprint FROM transactions WHERE account_id = $1 AND fingerprint = ANY($2::text[])",
    [accountId, rows.map((row) => row.fingerprint)],
  );
  return new Set(found.map((row) => row.fingerprint));
}

function period(rows: ImportRow[]) {
  if (!rows.length) return { periodStart: null, periodEnd: null };
  const dates = rows.map((row) => row.date).sort();
  return { periodStart: dates[0], periodEnd: dates[dates.length - 1] };
}

// --- Batches -----------------------------------------------------------------

/** An import batch as sent to the browser. */
export type ImportBatch = {
  id: number;
  accountId: number;
  fileName: string;
  /** Transactions in the file. */
  rowCount: number;
  /** New transactions saved. */
  importedCount: number;
  /** Rows skipped because they were already in the account. */
  duplicateCount: number;
  /** Earliest and latest transaction date in the file. */
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
};

export type ImportBatchRow = {
  id: number;
  account_id: number;
  file_name: string;
  row_count: number;
  imported_count: number;
  duplicate_count: number;
  period_start: string | null;
  period_end: string | null;
  created_at: Date;
};

export const BATCH_COLUMNS =
  "b.id, b.account_id, b.file_name, b.row_count, b.imported_count, b.duplicate_count, b.period_start, b.period_end, b.created_at";

export function toImportBatch(row: ImportBatchRow): ImportBatch {
  return {
    id: row.id,
    accountId: row.account_id,
    fileName: row.file_name,
    rowCount: row.row_count,
    importedCount: row.imported_count,
    duplicateCount: row.duplicate_count,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    createdAt: row.created_at.toISOString(),
  };
}

// --- Request body ------------------------------------------------------------

export type ImportRequest = {
  accountId: number;
  fileName: string;
  /** Identifies the file's contents (see hashFile in import-runner.ts). */
  fileHash: string;
  /** The import script's output: ScriptTransactions, but unchecked. */
  transactions: unknown[];
};

/** Validates an ImportRequest from a request body, except for the transactions themselves. */
export function readImportRequest(body: unknown): ImportRequest {
  const { accountId, fileName, fileHash, transactions } = (body ?? {}) as Record<string, unknown>;
  if (typeof fileName !== "string" || !fileName.trim() || fileName.length > 255) {
    throw new ApiError(400, "fileName must be the name of the uploaded file.");
  }
  if (typeof fileHash !== "string" || !/^[0-9a-f]{16}$/.test(fileHash)) {
    throw new ApiError(400, "fileHash must be 16 hexadecimal digits.");
  }
  if (!Array.isArray(transactions)) throw new ApiError(400, "transactions must be a list.");
  if (transactions.length === 0) {
    throw new ApiError(400, "The import script didn't find any transactions in this file.");
  }
  if (transactions.length > MAX_IMPORT_ROWS) {
    throw new ApiError(400, `A file can have at most ${MAX_IMPORT_ROWS} transactions.`);
  }
  return { accountId: accountId as number, fileName: fileName.trim(), fileHash, transactions };
}

// --- Preview and commit ------------------------------------------------------

export type PreviewRow =
  | {
      number: number;
      status: "new" | "duplicate";
      date: string;
      amount: number;
      currency: string;
      description: string;
    }
  | ({ status: "error" } & ImportRowError);

export type ImportPreview = {
  fileName: string;
  rowCount: number;
  newCount: number;
  duplicateCount: number;
  errorCount: number;
  periodStart: string | null;
  periodEnd: string | null;
  /** An earlier import of this exact file into the same account, if any. */
  alreadyImported: ImportBatch | null;
  /** Every row, in the script's order. */
  rows: PreviewRow[];
};

export async function previewImport(account: AccountRow, req: ImportRequest): Promise<ImportPreview> {
  const { rows, errors } = readTransactions(req.transactions, account.currency);
  const fingerprinted = withFingerprints(rows);
  const existing = await existingFingerprints(account.id, fingerprinted);

  const { rows: earlier } = await query<ImportBatchRow>(
    `SELECT ${BATCH_COLUMNS} FROM import_batches b
      WHERE b.account_id = $1 AND b.file_hash = $2
      ORDER BY b.created_at DESC LIMIT 1`,
    [account.id, req.fileHash],
  );

  const previewRows: PreviewRow[] = [
    ...fingerprinted.map(({ number, date, amount, currency, description, fingerprint }) => ({
      number,
      status: existing.has(fingerprint) ? ("duplicate" as const) : ("new" as const),
      date,
      amount,
      currency,
      description,
    })),
    ...errors.map((row) => ({ status: "error" as const, ...row })),
  ].sort((a, b) => a.number - b.number);

  return {
    fileName: req.fileName,
    rowCount: rows.length + errors.length,
    newCount: fingerprinted.length - existing.size,
    duplicateCount: existing.size,
    errorCount: errors.length,
    ...period(rows),
    alreadyImported: earlier[0] ? toImportBatch(earlier[0]) : null,
    rows: previewRows,
  };
}

/** Saves the file's new transactions as one batch, and auto-tags them. Refuses files with invalid rows. */
export async function commitImport(userId: number, req: ImportRequest): Promise<ImportBatch> {
  return transaction(async (client) => {
    // Locking the account serializes imports into it, so two uploads at once
    // can't both count the same rows as new.
    const { rows: accounts } = await client.query<Pick<AccountRow, "id" | "currency">>(
      "SELECT id, currency FROM accounts WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [req.accountId, userId],
    );
    const account = accounts[0];
    if (!account) throw new ApiError(404, "Account not found.");

    const { rows, errors } = readTransactions(req.transactions, account.currency);
    if (errors.length) {
      const first = errors[0];
      throw new ApiError(
        400,
        `${errors.length} row${errors.length > 1 ? "s have" : " has"} errors, so nothing was imported. ` +
          `First, row ${first.number}: ${first.error}`,
      );
    }
    const fingerprinted = withFingerprints(rows);
    const { periodStart, periodEnd } = period(rows);

    const { rows: batches } = await client.query<{ id: number }>(
      `INSERT INTO import_batches
         (account_id, file_name, file_hash, row_count, imported_count, duplicate_count, period_start, period_end)
       VALUES ($1, $2, $3, $4, 0, 0, $5, $6) RETURNING id`,
      [account.id, req.fileName, req.fileHash, rows.length, periodStart, periodEnd],
    );
    const batchId = batches[0].id;

    const inserted = await client.query(
      `INSERT INTO transactions (account_id, batch_id, date, amount, currency, description, raw, fingerprint)
       SELECT $1, $2, u.date, u.amount, u.currency, u.description, u.raw::jsonb, u.fingerprint
         FROM unnest($3::date[], $4::bigint[], $5::text[], $6::text[], $7::text[], $8::text[])
           AS u(date, amount, currency, description, raw, fingerprint)
       ON CONFLICT (account_id, fingerprint) DO NOTHING`,
      [
        account.id,
        batchId,
        fingerprinted.map((r) => r.date),
        fingerprinted.map((r) => r.amount),
        fingerprinted.map((r) => r.currency),
        fingerprinted.map((r) => r.description),
        fingerprinted.map((r) => r.raw && JSON.stringify(r.raw)),
        fingerprinted.map((r) => r.fingerprint),
      ],
    );
    const importedCount = inserted.rowCount ?? 0;
    if (importedCount === 0) {
      throw new ApiError(400, "Nothing to import: every transaction in this file is already in the account.");
    }
    await autoTagBatch(client, userId, batchId);

    const { rows: saved } = await client.query<ImportBatchRow>(
      `UPDATE import_batches b SET imported_count = $2, duplicate_count = $3
        WHERE b.id = $1 RETURNING ${BATCH_COLUMNS}`,
      [batchId, importedCount, rows.length - importedCount],
    );
    return toImportBatch(saved[0]);
  });
}
