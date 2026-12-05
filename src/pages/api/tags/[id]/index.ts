import { apiRoute, ApiError, check, parseId, withUser } from "@/lib/api";
import { isUniqueViolation, transaction } from "@/lib/db";
import {
  checkTagParent,
  DUPLICATE_TAG_MESSAGE,
  lockTagParents,
  TAG_COLUMNS,
  type Tag,
} from "@/lib/tags";
import { validateTagColor, validateTagName } from "@/lib/validation";

const NOT_FOUND = "Tag not found.";

export default apiRoute({
  /** Edit a tag: `{ name, color, parentId }` (parentId is null for no parent). */
  PATCH: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { name, color, parentId } = req.body ?? {};
    check(validateTagName(name), validateTagColor(color));
    try {
      const tag = await transaction(async (client) => {
        await checkTagParent(client, user.id, id, parentId);
        const { rows } = await client.query<Tag>(
          `UPDATE tags SET name = $3, color = $4, parent_id = $5
            WHERE id = $1 AND user_id = $2 RETURNING ${TAG_COLUMNS}`,
          [id, user.id, name.trim(), color, parentId],
        );
        if (!rows[0]) throw new ApiError(404, NOT_FOUND);
        return rows[0];
      });
      res.status(200).json({ tag });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, DUPLICATE_TAG_MESSAGE);
      throw err;
    }
  }),

  /** Delete a tag, removing it from its transactions. Its sub-tags become top-level tags. */
  DELETE: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    await transaction(async (client) => {
      const owned = await lockTagParents(client, user.id);
      if (!owned.has(id)) throw new ApiError(404, NOT_FOUND);
      // This also sets its sub-tags' parent_id to NULL
      await client.query("DELETE FROM tags WHERE id = $1", [id]);
    });
    res.status(200).json({ ok: true });
  }),
});
