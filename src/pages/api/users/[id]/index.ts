import { apiRoute, ApiError, check, parseUserId, withAdmin } from "@/lib/api";
import { isUniqueViolation, query } from "@/lib/db";
import { duplicateMessage, toPublicUser, USER_COLUMNS, type UserRow } from "@/lib/users";
import { validateEmail, validateUsername } from "@/lib/validation";

export default apiRoute({
  /** Edit email, username and admin role. Admins only. */
  PATCH: withAdmin(async (req, res, me) => {
    const id = parseUserId(req);
    const { email, username, isAdmin } = req.body ?? {};
    check(validateEmail(email), validateUsername(username));
    if (typeof isAdmin !== "boolean") throw new ApiError(400, "isAdmin must be true or false.");
    // Admins can't demote themselves, so there is always at least one admin.
    if (id === me.id && !isAdmin) throw new ApiError(400, "You can't remove your own admin role.");
    try {
      const { rows } = await query<UserRow>(
        `UPDATE users SET email = $2, username = $3, is_admin = $4
          WHERE id = $1 RETURNING ${USER_COLUMNS}`,
        [id, email.trim(), username, isAdmin],
      );
      if (!rows[0]) throw new ApiError(404, "User not found.");
      res.status(200).json({ user: toPublicUser(rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, duplicateMessage(err.constraint));
      throw err;
    }
  }),

  /** Delete a user (their sessions go with them). Admins only. */
  DELETE: withAdmin(async (req, res, me) => {
    const id = parseUserId(req);
    if (id === me.id) throw new ApiError(400, "You can't delete your own account.");
    const { rowCount } = await query("DELETE FROM users WHERE id = $1", [id]);
    if (!rowCount) throw new ApiError(404, "User not found.");
    res.status(200).json({ ok: true });
  }),
});
