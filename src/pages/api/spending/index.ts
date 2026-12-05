import { apiRoute, withUser } from "@/lib/api";
import { query } from "@/lib/db";
import type { Spending, TagSpending } from "@/lib/spending";

type SpendingRow = {
  month: string;
  currency: string;
  tag_id: number | null;
  tag_name: string | null;
  tag_color: string | null;
  amount: string; // Sums of BIGINTs come back from pg as strings
};

// Which tags each transaction counts towards, as a CTE named counted_tags
// without duplicates. $1 = user.

/** Its top-level tags, and the parents of its sub-tags. */
const TOP_LEVEL_TAGS = `
  counted_tags AS (
    SELECT DISTINCT tt.transaction_id, COALESCE(g.parent_id, g.id) AS tag_id
      FROM transaction_tags tt JOIN tags g ON g.id = tt.tag_id
     WHERE g.user_id = $1
  )`;

/** Its own tags. With both a tag and its sub-tag, only the sub-tag counts. */
const SEPARATE_TAGS = `
  counted_tags AS (
    SELECT tt.transaction_id, tt.tag_id
      FROM transaction_tags tt JOIN tags g ON g.id = tt.tag_id
     WHERE g.user_id = $1 AND NOT EXISTS (
       SELECT 1 FROM transaction_tags sub JOIN tags s ON s.id = sub.tag_id
        WHERE sub.transaction_id = tt.transaction_id AND s.parent_id = tt.tag_id
     )
  )`;

/**
 * A transaction that counts towards several tags is split evenly between
 * them. Any minor units left over go to the first ones, so the amounts always
 * add up to what was spent.
 */
async function getSpending(userId: number, countedTags: string): Promise<TagSpending[]> {
  const { rows } = await query<SpendingRow>(
    `WITH ${countedTags},
     -- One row for each tag a transaction counts towards, or one without a tag
     parts AS (
       SELECT to_char(t.date, 'YYYY-MM') AS month, t.currency, c.tag_id,
              -COALESCE(t.adjusted_amount, t.amount) AS total,
              count(*) OVER (PARTITION BY t.id) AS part_count,
              row_number() OVER (PARTITION BY t.id ORDER BY c.tag_id) AS part
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         LEFT JOIN counted_tags c ON c.transaction_id = t.id
        WHERE a.user_id = $1 AND COALESCE(t.adjusted_amount, t.amount) < 0
     )
     SELECT p.month, p.currency, g.id AS tag_id, g.name AS tag_name, g.color AS tag_color,
            sum(p.total / p.part_count
              + CASE WHEN p.part <= p.total % p.part_count THEN 1 ELSE 0 END) AS amount
       FROM parts p LEFT JOIN tags g ON g.id = p.tag_id
      GROUP BY p.month, p.currency, g.id
      ORDER BY p.month DESC, p.currency, amount DESC, g.id`,
    [userId],
  );
  return rows.map((row) => ({
    month: row.month,
    currency: row.currency,
    tag:
      row.tag_id === null ? null : { id: row.tag_id, name: row.tag_name!, color: row.tag_color! },
    amount: Number(row.amount),
  }));
}

export default apiRoute({
  /**
   * The user's spending by month, currency and tag, as `{ topLevel, separate }`
   * (see Spending). Spending is all money out, using reduced amounts; money
   * in is ignored.
   */
  GET: withUser(async (_req, res, user) => {
    const [topLevel, separate] = await Promise.all([
      getSpending(user.id, TOP_LEVEL_TAGS),
      getSpending(user.id, SEPARATE_TAGS),
    ]);
    const spending: Spending = { topLevel, separate };
    res.status(200).json(spending);
  }),
});
