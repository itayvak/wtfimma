import { apiRoute, ApiError, check, parseId, withUser } from "@/lib/api";
import { query, transaction } from "@/lib/db";
import {
  lockTagParents,
  rulesToJson,
  runRules,
  TAG_COLUMNS,
  type Tag,
} from "@/lib/tags";
import { validateTagRules } from "@/lib/validation";

const NOT_FOUND = "Tag not found.";

export default apiRoute({
  /** Replace all of a tag's auto-tag rules, for future imports: `{ rules }`. */
  PATCH: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { rules } = req.body ?? {};
    check(validateTagRules(rules));
    const { rows } = await query<Tag>(
      `UPDATE tags SET rules = $3 WHERE id = $1 AND user_id = $2 RETURNING ${TAG_COLUMNS}`,
      [id, user.id, rulesToJson(rules)],
    );
    if (!rows[0]) throw new ApiError(404, NOT_FOUND);
    res.status(200).json({ tag: rows[0] });
  }),

  /**
   * Replace a tag's rules, then re-run them and the rules of its sub-tags
   * on all of the user's transactions: `{ rules, dryRun }` → `{ tag, changes }`,
   * with RuleChanges for each tag. With dryRun, only counts the changes:
   * `{ changes }`. It's required, so that leaving it out can't change anything.
   */
  POST: withUser(async (req, res, user) => {
    const id = parseId(req, NOT_FOUND);
    const { rules, dryRun } = req.body ?? {};
    check(validateTagRules(rules));
    if (typeof dryRun !== "boolean") throw new ApiError(400, "dryRun must be true or false.");
    const rulesJson = rulesToJson(rules);

    const result = await transaction(async (client) => {
      const owned = await lockTagParents(client, user.id);
      if (!owned.has(id)) throw new ApiError(404, NOT_FOUND);
      if (dryRun) return { changes: await runRules(client, user.id, id, rulesJson, true) };
      const { rows } = await client.query<Tag>(
        `UPDATE tags SET rules = $2 WHERE id = $1 RETURNING ${TAG_COLUMNS}`,
        [id, rulesJson],
      );
      return { tag: rows[0], changes: await runRules(client, user.id, id, rulesJson, false) };
    });
    res.status(200).json(result);
  }),
});
