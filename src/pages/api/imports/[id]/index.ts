import { apiRoute, ApiError, parseId, withUser } from "@/lib/api";
import { query } from "@/lib/db";

const NOT_FOUND = "Import not found.";

export default apiRoute({
  /** Undo an import: deletes the batch and every transaction it created. */
  DELETE: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { rowCount } = await query(
      `DELETE FROM import_batches b USING accounts a
        WHERE b.id = $1 AND a.id = b.account_id AND a.user_id = $2`,
      [id, user.id],
    );
    if (!rowCount) throw new ApiError(404, NOT_FOUND);
    res.status(200).json({ ok: true });
  }),
});
