import { ACCOUNT_COLUMNS, DUPLICATE_ACCOUNT_MESSAGE, toAccount, type AccountRow } from "@/lib/accounts";
import { apiRoute, ApiError, check, withUser } from "@/lib/api";
import { isUniqueViolation, query } from "@/lib/db";
import { IMPORT_SCRIPT_TEMPLATE } from "@/lib/import-runtime";
import { validateAccountName, validateCurrency } from "@/lib/validation";

export default apiRoute({
  /** The user's accounts, by name. */
  GET: withUser(async (_req, res, user) => {
    const { rows } = await query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE user_id = $1 ORDER BY lower(name)`,
      [user.id],
    );
    res.status(200).json({ accounts: rows.map(toAccount) });
  }),

  /** Create an account, with the example import script: `{ name, currency }`. */
  POST: withUser(async (req, res, user) => {
    const { name, currency } = req.body ?? {};
    check(validateAccountName(name), validateCurrency(currency));
    try {
      const { rows } = await query<AccountRow>(
        `INSERT INTO accounts (user_id, name, currency, import_script)
         VALUES ($1, $2, $3, $4) RETURNING ${ACCOUNT_COLUMNS}`,
        [user.id, name.trim(), currency, IMPORT_SCRIPT_TEMPLATE],
      );
      res.status(201).json({ account: toAccount(rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, DUPLICATE_ACCOUNT_MESSAGE);
      throw err;
    }
  }),
});
