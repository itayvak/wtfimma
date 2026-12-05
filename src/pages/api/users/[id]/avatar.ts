import { apiRoute, ApiError, parseUserId, withUser } from "@/lib/api";
import { avatarType } from "@/lib/avatar";
import { query } from "@/lib/db";

export default apiRoute({
  /**
   * A user's profile picture. Your own, or anyone's for admins. Its URL
   * (PublicUser.avatarUrl) changes with the picture, so it's cached for good.
   */
  GET: withUser(async (req, res, me) => {
    const id = parseUserId(req);
    if (id !== me.id && !me.isAdmin) throw new ApiError(404, "User not found.");
    const { rows } = await query<{ avatar: Buffer | null }>("SELECT avatar FROM users WHERE id = $1", [
      id,
    ]);
    const avatar = rows[0]?.avatar;
    const type = avatar && avatarType(avatar);
    if (!type) throw new ApiError(404, "No profile picture.");
    res.setHeader("Content-Type", type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.status(200).send(avatar);
  }),
});
