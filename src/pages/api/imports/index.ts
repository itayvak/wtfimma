import { apiRoute, queryInt, withUser } from "@/lib/api";
import { query } from "@/lib/db";
import {
  BATCH_COLUMNS,
  commitImport,
  readImportRequest,
  toImportBatch,
  type ImportBatchRow,
} from "@/lib/imports";

// Each transaction includes its original row, so imports can be large. Next reads
// `config` from the source at build time, so the limit must be a literal here.
export const config = { api: { bodyParser: { sizeLimit: "20mb" } } };

export default apiRoute({
  /** The user's imports, newest first. `?accountId=` limits them to one account. */
  GET: withUser(async (req, res, user) => {
    const accountId = queryInt(req, "accountId");
    const { rows } = await query<ImportBatchRow>(
      `SELECT ${BATCH_COLUMNS} FROM import_batches b JOIN accounts a ON a.id = b.account_id
        WHERE a.user_id = $1 AND ($2::int IS NULL OR b.account_id = $2)
        ORDER BY b.created_at DESC, b.id DESC`,
      [user.id, accountId ?? null],
    );
    res.status(200).json({ imports: rows.map(toImportBatch) });
  }),

  /**
   * Save an import script's output: an ImportRequest → `{ batch }`. Saves only the
   * rows not already in the account, and nothing if any row is invalid.
   */
  POST: withUser(async (req, res, user) => {
    const batch = await commitImport(user.id, readImportRequest(req.body));
    res.status(201).json({ batch });
  }),
});
