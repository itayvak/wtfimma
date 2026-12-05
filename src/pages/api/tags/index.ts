import { apiRoute, ApiError, check, withUser } from "@/lib/api";
import { isUniqueViolation, query, transaction } from "@/lib/db";
import { checkTagParent, DUPLICATE_TAG_MESSAGE, TAG_COLUMNS, type Tag } from "@/lib/tags";
import { validateTagColor, validateTagName } from "@/lib/validation";

export default apiRoute({
  /** The user's tags, by name. */
  GET: withUser(async (_req, res, user) => {
    const { rows } = await query<Tag>(
      `SELECT ${TAG_COLUMNS} FROM tags WHERE user_id = $1 ORDER BY lower(name)`,
      [user.id],
    );
    res.status(200).json({ tags: rows });
  }),

  /** Create a tag: `{ name, color, parentId }` (parentId is null for no parent). */
  POST: withUser(async (req, res, user) => {
    const { name, color, parentId } = req.body ?? {};
    check(validateTagName(name), validateTagColor(color));
    try {
      const tag = await transaction(async (client) => {
        await checkTagParent(client, user.id, null, parentId);
        const { rows } = await client.query<Tag>(
          `INSERT INTO tags (user_id, name, color, parent_id)
           VALUES ($1, $2, $3, $4) RETURNING ${TAG_COLUMNS}`,
          [user.id, name.trim(), color, parentId],
        );
        return rows[0];
      });
      res.status(201).json({ tag });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, DUPLICATE_TAG_MESSAGE);
      throw err;
    }
  }),
});
