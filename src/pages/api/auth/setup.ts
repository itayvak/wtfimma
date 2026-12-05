import { apiRoute, ApiError, check } from "@/lib/api";
import { transaction } from "@/lib/db";
import { createSession } from "@/lib/session";
import { hashPassword, toPublicUser, USER_COLUMNS } from "@/lib/users";
import { validateEmail, validatePassword, validateUsername } from "@/lib/validation";

/** Creates the first user, as an admin. Only works while there are no users. */
export default apiRoute({
  async POST(req, res) {
    const { email, username, password } = req.body ?? {};
    check(validateEmail(email), validateUsername(username), validatePassword(password));
    const passwordHash = await hashPassword(password);

    const user = await transaction(async (client) => {
      // Lock so two simultaneous setup requests can't both create an admin.
      await client.query("LOCK TABLE users IN EXCLUSIVE MODE");
      const { rows: existing } = await client.query("SELECT 1 FROM users LIMIT 1");
      if (existing.length) throw new ApiError(409, "Setup is already done. Log in instead.");
      const { rows } = await client.query(
        `INSERT INTO users (email, username, password_hash, is_admin)
         VALUES ($1, $2, $3, TRUE) RETURNING ${USER_COLUMNS}`,
        [email.trim(), username, passwordHash],
      );
      return toPublicUser(rows[0]);
    });

    await createSession(req, res, user.id);
    res.status(201).json({ user });
  },
});
