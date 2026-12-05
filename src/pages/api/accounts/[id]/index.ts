import {
  ACCOUNT_COLUMNS,
  DUPLICATE_ACCOUNT_MESSAGE,
  getOwnedAccount,
  toAccount,
  type AccountRow,
} from "@/lib/accounts";
import { apiRoute, ApiError, check, parseId, withUser } from "@/lib/api";
import { isUniqueViolation, query } from "@/lib/db";
import { validateAccountName, validateCurrency, validateImportScript } from "@/lib/validation";

const NOT_FOUND = "Account not found.";

export default apiRoute({
  GET: withUser(async (req, res, user) => {
    const account = await getOwnedAccount(user.id, parseId(req, NOT_FOUND));
    res.status(200).json({ account: toAccount(account) });
  }),

  /**
   * Edit any of `{ name, currency, importScript }`. What's left out stays the same,
   * as the script is edited separately from the rest. Changing the currency only changes the
   * fallback for future imports; saved transactions keep their own.
   */
  PATCH: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { name, currency, importScript } = req.body ?? {};
    check(
      name === undefined ? null : validateAccountName(name),
      currency === undefined ? null : validateCurrency(currency),
      importScript === undefined ? null : validateImportScript(importScript),
    );
    try {
      const { rows } = await query<AccountRow>(
        `UPDATE accounts
            SET name = COALESCE($3, name),
                currency = COALESCE($4, currency),
                import_script = COALESCE($5, import_script)
          WHERE id = $1 AND user_id = $2 RETURNING ${ACCOUNT_COLUMNS}`,
        [id, user.id, name?.trim(), currency, importScript],
      );
      if (!rows[0]) throw new ApiError(404, NOT_FOUND);
      res.status(200).json({ account: toAccount(rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, DUPLICATE_ACCOUNT_MESSAGE);
      throw err;
    }
  }),

  /** Delete an account with all its imports and transactions. */
  DELETE: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { rowCount } = await query("DELETE FROM accounts WHERE id = $1 AND user_id = $2", [id, user.id]);
    if (!rowCount) throw new ApiError(404, NOT_FOUND);
    res.status(200).json({ ok: true });
  }),
});
