import { apiRoute, ApiError } from "@/lib/api";
import { query } from "@/lib/db";
import { createSession } from "@/lib/session";
import { getDummyHash, verifyPassword } from "@/lib/users";

/** Logs in with a username or an email, plus the password. */
export default apiRoute({
  async POST(req, res) {
    const { login, password } = req.body ?? {};
    if (typeof login !== "string" || typeof password !== "string" || !login || !password) {
      throw new ApiError(400, "Enter your username or email and your password.");
    }
    // Usernames can't contain "@", so the two can't be confused.
    const column = login.includes("@") ? "email" : "username";
    const { rows } = await query<{ id: number; password_hash: string }>(
      `SELECT id, password_hash FROM users WHERE lower(${column}) = lower($1)`,
      [login.trim()],
    );
    const row = rows[0];
    const ok = await verifyPassword(password, row?.password_hash ?? (await getDummyHash()));
    if (!row || !ok) throw new ApiError(401, "Wrong username, email or password.");

    await createSession(req, res, row.id);
    res.status(200).json({ ok: true });
  },
});
