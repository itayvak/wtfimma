import type { CSSProperties } from "react";
import { InputChip } from "anvilui";
import { textColorOn } from "@/lib/tag-colors";
import type { TagNode } from "@/lib/tag-tree";

/** A read-only chip with a tag's name, in its color. */
export function TagChip({ node: { tag, color } }: { node: TagNode }) {
  return (
    <InputChip size="small" className="tag-chip" style={tagChipColors(color)}>
      {tag.name}
    </InputChip>
  );
}

/** The colors of a `.tag-chip`. */
export const tagChipColors = (color: string) =>
  ({ "--tag-color": color, "--tag-text-color": textColorOn(color) }) as CSSProperties;
