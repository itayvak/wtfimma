import { apiRoute, ApiError, withUser } from "@/lib/api";
import { AVATAR_MAX_BYTES, avatarType } from "@/lib/avatar";
import { query } from "@/lib/db";
import { toPublicUser, USER_COLUMNS, type UserRow } from "@/lib/users";

export default apiRoute({
  /**
   * Set your own profile picture: `{ image }`, a base64 WebP or JPEG that the
   * browser already shrank (see shrinkAvatar). Any logged-in user.
   */
  POST: withUser(async (req, res, me) => {
    const { image } = req.body ?? {};
    // Checked before decoding, so a huge string isn't decoded for nothing.
    if (typeof image !== "string" || image.length > Math.ceil(AVATAR_MAX_BYTES / 3) * 4) {
      throw new ApiError(400, "The picture is too big.");
    }
    const bytes = Buffer.from(image, "base64");
    if (bytes.length > AVATAR_MAX_BYTES) throw new ApiError(400, "The picture is too big.");
    if (!avatarType(bytes)) throw new ApiError(400, "The picture must be a WebP or JPEG.");
    const { rows } = await query<UserRow>(
      `UPDATE users SET avatar = $2, avatar_updated_at = now() WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [me.id, bytes],
    );
    res.status(200).json({ user: toPublicUser(rows[0]) });
  }),

  /** Remove your own profile picture. */
  DELETE: withUser(async (req, res, me) => {
    const { rows } = await query<UserRow>(
      `UPDATE users SET avatar = NULL, avatar_updated_at = NULL WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [me.id],
    );
    res.status(200).json({ user: toPublicUser(rows[0]) });
  }),
});
