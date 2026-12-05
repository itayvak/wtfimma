import type { TagSpending } from "./spending";
import { buildTagTree } from "./tag-tree";
import type { Tag } from "./tags";

// Arranges spending by tags and their sub-tags. Browser-safe.

/** A tag with spending, or with sub-tags that have spending. */
export type SpendingNode = {
  /** Unique in the tree. */
  id: string;
  /** "… (no sub-tag)" nodes have the same one as their parent. */
  tagId: number;
  name: string;
  /** The top-level tag's color, "#rrggbb". Sub-tags are a shade of it. */
  color: string;
  /** Which shade of the color a sub-tag has (see subTagColor). Otherwise null. */
  shade: number | null;
  /** The name of the tag it's a sub-tag of. */
  parentName: string | null;
  /** Includes its children. If it has any, it's exactly their total. */
  amount: number;
  /** Always empty for sub-tags. */
  children: SpendingNode[];
};

export const sumAmounts = (items: { amount: number }[]) =>
  items.reduce((sum, item) => sum + item.amount, 0);

const byAmount = (a: SpendingNode, b: SpendingNode) => b.amount - a.amount;

/**
 * One month's spending in one currency as a tree, with the largest amounts
 * first at each level. If a tag has spending both in its sub-tags and of its
 * own, its own becomes a child named "… (no sub-tag)". Skips untagged spending.
 *
 * Tags that aren't in `tags` are at the top level, so without any the result is flat.
 */
export function buildSpendingTree(spending: TagSpending[], tags: Tag[]): SpendingNode[] {
  const tagNodes = new Map(buildTagTree(tags).map((node) => [node.tag.id, node]));
  const nodes = new Map<number, SpendingNode>();
  const topLevel: SpendingNode[] = [];

  function getNode({ id, name, color }: Pick<Tag, "id" | "name" | "color">): SpendingNode {
    const existing = nodes.get(id);
    if (existing) return existing;
    const tagNode = tagNodes.get(id);
    const parent = tagNode?.parent ? getNode(tagNode.parent) : null;
    const node: SpendingNode = {
      id: String(id),
      tagId: id,
      name,
      color: parent?.color ?? color,
      shade: tagNode?.shade ?? null,
      parentName: parent?.name ?? null,
      amount: 0,
      children: [],
    };
    nodes.set(id, node);
    (parent?.children ?? topLevel).push(node);
    return node;
  }

  // At first, amounts don't include children
  for (const { tag, amount } of spending) if (tag) getNode(tag).amount += amount;

  for (const node of topLevel) {
    const { id, name, amount, children } = node;
    if (children.length === 0) continue;
    if (amount > 0) {
      children.push({ ...node, id: `${id}-own`, name: `${name} (no sub-tag)`, children: [] });
    }
    children.sort(byAmount);
    node.amount = sumAmounts(children);
  }
  return topLevel.sort(byAmount);
}

/** Every node, each followed by its children. depth is 0 for the top level and 1 for children. */
export function flattenSpendingTree(
  tree: SpendingNode[],
): { node: SpendingNode; depth: number }[] {
  return tree.flatMap((node) => [
    { node, depth: 0 },
    ...node.children.map((child) => ({ node: child, depth: 1 })),
  ]);
}
