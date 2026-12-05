import { apiRoute, queryDate, queryInt, withUser } from "@/lib/api";
import { query } from "@/lib/db";
import { toTransaction, TRANSACTION_COLUMNS, type TransactionRow } from "@/lib/transactions";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

export default apiRoute({
  /**
   * The user's transactions, newest first, as `{ transactions, total }`.
   * Filters: `?accountId=`, `?batchId=`, `?tagId=` (also matches its sub-tags),
   * `?from=` and `?to=` (`"YYYY-MM-DD"`, both days included).
   * Paging: `?limit=` (max 500), `?offset=`.
   */
  GET: withUser(async (req, res, user) => {
    const accountId = queryInt(req, "accountId") ?? null;
    const batchId = queryInt(req, "batchId") ?? null;
    const tagId = queryInt(req, "tagId") ?? null;
    const from = queryDate(req, "from") ?? null;
    const to = queryDate(req, "to") ?? null;
    const limit = Math.min(queryInt(req, "limit") ?? DEFAULT_LIMIT, MAX_LIMIT);
    const offset = queryInt(req, "offset") ?? 0;

    const where = `a.user_id = $1
      AND ($2::int IS NULL OR t.account_id = $2)
      AND ($3::int IS NULL OR t.batch_id = $3)
      AND ($4::int IS NULL OR EXISTS (
        SELECT 1 FROM transaction_tags tt
         WHERE tt.transaction_id = t.id AND tt.tag_id IN (
           SELECT id FROM tags WHERE user_id = $1 AND (id = $4 OR parent_id = $4)
         )
      ))
      AND ($5::date IS NULL OR t.date >= $5)
      AND ($6::date IS NULL OR t.date <= $6)`;
    const params = [user.id, accountId, batchId, tagId, from, to];

    const [page, count] = await Promise.all([
      query<TransactionRow>(
        `SELECT ${TRANSACTION_COLUMNS} FROM transactions t JOIN accounts a ON a.id = t.account_id
          WHERE ${where} ORDER BY t.date DESC, t.id DESC LIMIT $7 OFFSET $8`,
        [...params, limit, offset],
      ),
      query<{ count: string }>(
        `SELECT count(*) FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE ${where}`,
        params,
      ),
    ]);
    res.status(200).json({ transactions: page.rows.map(toTransaction), total: Number(count.rows[0].count) });
  }),
});
