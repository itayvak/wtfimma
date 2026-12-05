import { apiRoute, ApiError, check, withUser } from "@/lib/api";
import { query } from "@/lib/db";
import { destroyUserSessions } from "@/lib/session";
import { hashPassword, verifyPassword } from "@/lib/users";
import { validatePassword } from "@/lib/validation";

/**
 * Change your own password. Needs the current one, and logs out your other
 * sessions (this one stays logged in).
 */
export default apiRoute({
  POST: withUser(async (req, res, me) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== "string" || !currentPassword) {
      throw new ApiError(400, "Enter your current password.");
    }
    check(validatePassword(newPassword));

    const { rows } = await query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [me.id],
    );
    if (!(await verifyPassword(currentPassword, rows[0].password_hash))) {
      throw new ApiError(400, "Your current password is wrong.");
    }

    await query("UPDATE users SET password_hash = $2 WHERE id = $1", [
      me.id,
      await hashPassword(newPassword),
    ]);
    await destroyUserSessions(me.id, req);
    res.status(200).json({ ok: true });
  }),
});
