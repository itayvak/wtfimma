import type { TagNode } from "@/lib/tag-tree";
import { TagChip } from "./TagChip";

/** A tag in an indented list. Says what it's a sub-tag of to screen readers, which can't see that. */
export function TagTreeLabel({ node }: { node: TagNode }) {
  return (
    <>
      <TagChip node={node} />
      {node.parent && <span className="visually-hidden">, sub-tag of {node.parent.name}</span>}
    </>
  );
}

/** Indents something by a tag's depth in the tree. */
export const tagIndent = (depth: number): React.CSSProperties => ({
  paddingInlineStart: `calc(${depth} * var(--avl-spacing-x6))`,
});
