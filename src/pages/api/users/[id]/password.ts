import { apiRoute, ApiError, check, parseUserId, withAdmin } from "@/lib/api";
import { query } from "@/lib/db";
import { destroyUserSessions } from "@/lib/session";
import { hashPassword } from "@/lib/users";
import { validatePassword } from "@/lib/validation";

/**
 * An admin sets a new password for a user. That user's other sessions are
 * logged out (the admin's own current session is kept when resetting their own).
 */
export default apiRoute({
  POST: withAdmin(async (req, res, me) => {
    const id = parseUserId(req);
    const { password } = req.body ?? {};
    check(validatePassword(password));
    const { rowCount } = await query("UPDATE users SET password_hash = $2 WHERE id = $1", [
      id,
      await hashPassword(password),
    ]);
    if (!rowCount) throw new ApiError(404, "User not found.");
    await destroyUserSessions(id, id === me.id ? req : undefined);
    res.status(200).json({ ok: true });
  }),
});
