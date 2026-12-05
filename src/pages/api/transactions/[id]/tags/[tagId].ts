import type { NextApiRequest } from "next";
import { apiRoute, ApiError, parseId, withUser } from "@/lib/api";
import { query } from "@/lib/db";

const NOT_FOUND = "Transaction or tag not found.";

/** The ids from the URL, or a 404 unless the user owns both the transaction and the tag. */
async function getOwnedIds(req: NextApiRequest, userId: number): Promise<[number, number]> {
  const id = parseId(req, NOT_FOUND);
  const tagId = parseId(req, NOT_FOUND, "tagId");
  const { rows } = await query(
    `SELECT 1 FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN tags g ON g.user_id = a.user_id
      WHERE t.id = $1 AND g.id = $2 AND a.user_id = $3`,
    [id, tagId, userId],
  );
  if (!rows[0]) throw new ApiError(404, NOT_FOUND);
  return [id, tagId];
}

export default apiRoute({
  /** Add the tag to the transaction. If a rule already added it, it becomes the user's. */
  POST: withUser(async (req, res, user) => {
    await query(
      `INSERT INTO transaction_tags (transaction_id, tag_id) VALUES ($1, $2)
       ON CONFLICT (transaction_id, tag_id) DO UPDATE SET automatic = FALSE`,
      await getOwnedIds(req, user.id),
    );
    res.status(200).json({ ok: true });
  }),

  /** Remove the tag from the transaction. Does nothing if it doesn't have it. */
  DELETE: withUser(async (req, res, user) => {
    await query(
      "DELETE FROM transaction_tags WHERE transaction_id = $1 AND tag_id = $2",
      await getOwnedIds(req, user.id),
    );
    res.status(200).json({ ok: true });
  }),
});
