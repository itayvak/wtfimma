import { apiRoute, ApiError, check, withUser } from "@/lib/api";
import { isUniqueViolation, query } from "@/lib/db";
import { duplicateMessage, toPublicUser, USER_COLUMNS, type UserRow } from "@/lib/users";
import { validateEmail, validateUsername } from "@/lib/validation";

export default apiRoute({
  /** Change your own email and username. Any logged-in user. */
  PATCH: withUser(async (req, res, me) => {
    const { email, username } = req.body ?? {};
    check(validateEmail(email), validateUsername(username));
    try {
      const { rows } = await query<UserRow>(
        `UPDATE users SET email = $2, username = $3 WHERE id = $1 RETURNING ${USER_COLUMNS}`,
        [me.id, email.trim(), username],
      );
      res.status(200).json({ user: toPublicUser(rows[0]) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, duplicateMessage(err.constraint));
      throw err;
    }
  }),
});
