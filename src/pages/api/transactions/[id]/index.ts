import { apiRoute, ApiError, check, parseId, withUser } from "@/lib/api";
import { query } from "@/lib/db";
import {
  toTransaction,
  TRANSACTION_COLUMNS,
  type TransactionDetail,
  type TransactionRow,
} from "@/lib/transactions";
import { validateAdjustedAmount, validateNote } from "@/lib/validation";

const NOT_FOUND = "Transaction not found.";

type DetailRow = TransactionRow & { raw: Record<string, string> | null };

export default apiRoute({
  /** One transaction, including the original CSV row it came from. */
  GET: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { rows } = await query<DetailRow>(
      `SELECT ${TRANSACTION_COLUMNS}, t.raw FROM transactions t JOIN accounts a ON a.id = t.account_id
        WHERE t.id = $1 AND a.user_id = $2`,
      [id, user.id],
    );
    if (!rows[0]) throw new ApiError(404, NOT_FOUND);
    const transaction: TransactionDetail = { ...toTransaction(rows[0]), raw: rows[0].raw };
    res.status(200).json({ transaction });
  }),

  /**
   * Edit any of the user's own fields: `{ note, adjustedAmount }`. What's left
   * out stays the same. A note of null or "" clears it. An adjustedAmount of
   * null, or the original amount, goes back to the original amount. Bank data
   * can't be edited.
   */
  PATCH: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { note, adjustedAmount } = req.body ?? {};
    check(note === undefined ? null : validateNote(note));
    if (adjustedAmount !== undefined && adjustedAmount !== null) {
      // The amount never changes, so it's still the same when this is saved
      const { rows } = await query<{ amount: string }>(
        `SELECT t.amount FROM transactions t JOIN accounts a ON a.id = t.account_id
          WHERE t.id = $1 AND a.user_id = $2`,
        [id, user.id],
      );
      if (!rows[0]) throw new ApiError(404, NOT_FOUND);
      check(validateAdjustedAmount(adjustedAmount, Number(rows[0].amount)));
    }
    const { rows } = await query<TransactionRow>(
      `UPDATE transactions t
          SET note = CASE WHEN $3 THEN $4 ELSE t.note END,
              adjusted_amount = CASE WHEN $5 THEN NULLIF($6::bigint, t.amount) ELSE t.adjusted_amount END,
              updated_at = now()
         FROM accounts a
        WHERE t.id = $1 AND a.id = t.account_id AND a.user_id = $2
        RETURNING ${TRANSACTION_COLUMNS}`,
      [
        id,
        user.id,
        note !== undefined,
        note?.trim() || null,
        adjustedAmount !== undefined,
        adjustedAmount ?? null,
      ],
    );
    if (!rows[0]) throw new ApiError(404, NOT_FOUND);
    res.status(200).json({ transaction: toTransaction(rows[0]) });
  }),
});
