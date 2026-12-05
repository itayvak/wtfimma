import type { PoolClient } from "pg";
import { ApiError } from "./api";
import { minorDigits } from "./money";
import { CURRENCY_CODES, type TagRule } from "./validation";

// Server-only.

/** A tag as sent to the browser. Tags are private to their user. */
export type Tag = {
  id: number;
  name: string;
  /**
   * "#rrggbb", in lowercase. Sub-tags are shown in a shade of their parent's
   * instead (see buildTagTree), and only use this if they become top-level.
   */
  color: string;
  /** The top-level tag this is a sub-tag of, if any. Sub-tags can't have sub-tags. */
  parentId: number | null;
  /** Imported transactions that match any of these get the tag. */
  rules: TagRule[];
};

export const TAG_COLUMNS = `id, name, color, parent_id AS "parentId", rules`;

export const DUPLICATE_TAG_MESSAGE = "You already have a tag with this name.";

/**
 * Validated rules as JSON for the database. Their spaces are cleaned up in the
 * same way as imported descriptions', so that they can match.
 */
export function rulesToJson(rules: TagRule[]): string {
  return JSON.stringify(
    rules.map(({ conditions }) => ({
      conditions: conditions.map(({ type, values }) => ({
        type,
        values: values.map((value) => value.trim().replace(/\s+/g, " ")),
      })),
    })),
  );
}

/**
 * SQL for how many minor units (see money.ts) are in one unit of transaction
 * t's currency, such as 100 cents in a dollar. The codes come from Intl, not
 * from users.
 */
const MINOR_UNITS = `CASE t.currency
  ${CURRENCY_CODES.filter((code) => minorDigits(code) !== 2)
    .map((code) => `WHEN '${code}' THEN ${10 ** minorDigits(code)}`)
    .join(" ")}
  ELSE 100 END`;

/**
 * SQL for whether transaction t matches any of the rules in a JSONB
 * expression, meaning all of that rule's conditions. A description condition
 * matches if any of its values does. NUMERIC keeps amounts exact. Rules
 * without conditions, and unknown or empty conditions, never match. Uses the
 * original amounts, so reducing one doesn't change which tags match.
 */
const matchesRules = (rules: string) => `EXISTS (
  SELECT 1 FROM jsonb_array_elements(${rules}) AS r(rule)
   WHERE jsonb_array_length(r.rule->'conditions') > 0
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_to_recordset(r.rule->'conditions') AS c("type" text, "values" jsonb)
        WHERE NOT COALESCE(CASE c."type"
          WHEN 'descriptionEquals' THEN EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(c."values") AS v
             WHERE lower(t.description) = lower(v)
          )
          -- Unlike LIKE, strpos has no special characters
          WHEN 'descriptionIncludes' THEN EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(c."values") AS v
             WHERE strpos(lower(t.description), lower(v)) > 0
          )
          WHEN 'amountAbove' THEN t.amount > (c."values"->>0)::numeric * ${MINOR_UNITS}
          WHEN 'amountBelow' THEN t.amount < (c."values"->>0)::numeric * ${MINOR_UNITS}
          WHEN 'amountEquals' THEN t.amount = (c."values"->>0)::numeric * ${MINOR_UNITS}
          ELSE FALSE
        END, FALSE)
     )
)`;

/** Adds tags to a batch's transactions, based on the rules of the user's tags. */
export async function autoTagBatch(client: PoolClient, userId: number, batchId: number) {
  // So that no tag is deleted, or its rules re-run, before this is saved
  await lockTagParents(client, userId);
  await client.query(
    `INSERT INTO transaction_tags (transaction_id, tag_id, automatic)
     SELECT t.id, g.id, TRUE
       FROM transactions t
       JOIN tags g ON g.user_id = $1
      WHERE t.batch_id = $2 AND ${matchesRules("g.rules")}
     ON CONFLICT DO NOTHING`,
    [userId, batchId],
  );
}

/** How many transactions get or lose a tag when its rules are re-run. */
export type RuleChanges = { tagId: number; name: string; added: number; removed: number };

// What re-running a tag's rules changes. Counting and making the changes both
// use these, so the numbers the user confirms are for the same changes.

/** Matching transactions without the tag. $1 = user, $2 = tag, $3 = rules. */
const TO_ADD = `
  FROM transactions t JOIN accounts a ON a.id = t.account_id
 WHERE a.user_id = $1 AND ${matchesRules("$3::jsonb")}
   AND NOT EXISTS (
     SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.id AND tt.tag_id = $2::int
   )`;

/** Tags that rules added to transactions that don't match any more. $1 = tag, $2 = rules. */
const TO_REMOVE = `tt.transaction_id = t.id AND tt.tag_id = $1::int AND tt.automatic
   AND NOT ${matchesRules("$2::jsonb")}`;

/** Counts what applyRules would change, without changing anything. */
async function countRuleChanges(
  client: PoolClient,
  userId: number,
  tagId: number,
  rulesJson: string,
) {
  const added = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count ${TO_ADD}`,
    [userId, tagId, rulesJson],
  );
  const removed = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM transaction_tags tt, transactions t WHERE ${TO_REMOVE}`,
    [tagId, rulesJson],
  );
  return { added: added.rows[0].count, removed: removed.rows[0].count };
}

/** Updates which of the user's transactions have the tag. Keeps tags the user added. */
async function applyRules(client: PoolClient, userId: number, tagId: number, rulesJson: string) {
  const removed = await client.query(
    `DELETE FROM transaction_tags tt USING transactions t WHERE ${TO_REMOVE}`,
    [tagId, rulesJson],
  );
  const added = await client.query(
    `INSERT INTO transaction_tags (transaction_id, tag_id, automatic)
     SELECT t.id, $2::int, TRUE ${TO_ADD}
     ON CONFLICT DO NOTHING`,
    [userId, tagId, rulesJson],
  );
  return { added: added.rowCount ?? 0, removed: removed.rowCount ?? 0 };
}

/**
 * Re-runs the rules of a tag and its sub-tags on all of the user's
 * transactions, or only counts the changes (dryRun). The tag uses the given
 * rules, and its sub-tags use their saved ones. Returns each tag's changes,
 * starting with the tag itself.
 *
 * First check that the tag is the user's, and lock their tags (lockTagParents).
 */
export async function runRules(
  client: PoolClient,
  userId: number,
  tagId: number,
  rulesJson: string,
  dryRun: boolean,
): Promise<RuleChanges[]> {
  const { rows: tags } = await client.query<Pick<Tag, "id" | "name" | "rules">>(
    `SELECT id, name, rules FROM tags
      WHERE user_id = $2 AND (id = $1 OR parent_id = $1)
      ORDER BY id <> $1, lower(name)`,
    [tagId, userId],
  );
  const run = dryRun ? countRuleChanges : applyRules;
  const changes: RuleChanges[] = [];
  for (const { id, name, rules } of tags) {
    const json = id === tagId ? rulesJson : JSON.stringify(rules);
    changes.push({ tagId: id, name, ...(await run(client, userId, id, json)) });
  }
  return changes;
}

/**
 * Locks the user's tags until the transaction ends and returns each one's
 * parent. Anything that depends on the tree has to do this first, so that
 * changes made at the same time can't nest tags too deeply or use a deleted parent.
 */
export async function lockTagParents(client: PoolClient, userId: number) {
  const { rows } = await client.query<{ id: number; parent_id: number | null }>(
    // Always in the same order, so two requests can't wait for each other
    "SELECT id, parent_id FROM tags WHERE user_id = $1 ORDER BY id FOR UPDATE",
    [userId],
  );
  return new Map(rows.map((row) => [row.id, row.parent_id]));
}

/**
 * Throws a 400 unless parentId is null, or the tag can be a sub-tag of it:
 * it has to be another of the user's top-level tags, and the tag can't have
 * sub-tags of its own. tagId is null for a new tag.
 */
export async function checkTagParent(
  client: PoolClient,
  userId: number,
  tagId: number | null,
  parentId: unknown,
) {
  if (parentId === null) return;
  const parents = await lockTagParents(client, userId);
  if (typeof parentId !== "number" || !parents.has(parentId)) {
    throw new ApiError(400, "The parent tag wasn't found.");
  }
  if (parentId === tagId) throw new ApiError(400, "A tag can't be a sub-tag of itself.");
  if (parents.get(parentId) !== null) throw new ApiError(400, "Sub-tags can't have sub-tags.");
  if (tagId === null) return;
  // Not from parents, which doesn't include sub-tags created while waiting for the lock
  const { rowCount } = await client.query(
    "SELECT 1 FROM tags WHERE parent_id = $1 AND user_id = $2 LIMIT 1",
    [tagId, userId],
  );
  if (rowCount) throw new ApiError(400, "A tag that has sub-tags can't be a sub-tag itself.");
}
