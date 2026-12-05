import { apiRoute, ApiError, check, withAdmin } from "@/lib/api";
import { isUniqueViolation, query } from "@/lib/db";
import { duplicateMessage, hashPassword, toPublicUser, USER_COLUMNS, type UserRow } from "@/lib/users";
import { validateEmail, validatePassword, validateUsername } from "@/lib/validation";

export default apiRoute({
  /** All users, oldest first. Admins only. */
  GET: withAdmin(async (_req, res) => {
    const { rows } = await query<UserRow>(`SELECT ${USER_COLUMNS} FROM users ORDER BY id`);
    res.status(200).json({ users: rows.map(toPublicUser) });
  }),

  /** Create a user. Admins only. */
  POST: withAdmin(async (req, res) => {
    const { email, username, password, isAdmin } = req.body ?? {};
    check(validateEmail(email), validateUsername(username), validatePassword(password));
    try {
      const { rows } = await query<UserRow>(
        `INSERT INTO users (email, username, password_hash, is_admin)
         VALUES ($1, $2, $3, $4) RETURNING ${USER_COLUMNS}`,
        [email.trim(), username, await hashPassword(password), isAdmin === true],
      );
      res.status(201).json({ user: toPublicUser(rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, duplicateMessage(err.constraint));
      throw err;
    }
  }),
});
