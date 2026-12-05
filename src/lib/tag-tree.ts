import { byName } from "./format";
import { SUB_TAG_SHADES, subTagColor } from "./tag-colors";
import type { Tag } from "./tags";

// Tags can have sub-tags through their parentId, but sub-tags can't. Browser-safe.

/** A tag, its place in the tree, and the color to show it in. */
export type TagNode = {
  tag: Tag;
  parent: Tag | null;
  /** 0 for top-level tags, 1 for sub-tags. */
  depth: number;
  /** Which shade of its parent's color a sub-tag has (see subTagColor). null for top-level tags. */
  shade: number | null;
  /** Use this instead of tag.color, which isn't what sub-tags are shown in. */
  color: string;
};

/** Every top-level tag, by name, each followed by its sub-tags. */
export function buildTagTree(tags: Tag[]): TagNode[] {
  return tags
    .filter((tag) => tag.parentId === null)
    .sort(byName)
    .flatMap((parent) => {
      const subTags = tags
        .filter((tag) => tag.parentId === parent.id)
        // Oldest first, so that adding a sub-tag doesn't change the others' shades
        .sort((a, b) => a.id - b.id)
        .map((tag, i): TagNode => {
          const shade = i % SUB_TAG_SHADES;
          return { tag, parent, depth: 1, shade, color: subTagColor(parent.color, shade) };
        })
        .sort((a, b) => byName(a.tag, b.tag));
      return [{ tag: parent, parent: null, depth: 0, shade: null, color: parent.color }, ...subTags];
    });
}

/** The ids of a tag and its sub-tags. */
export function withSubTags(tags: Tag[], id: number): Set<number> {
  return new Set([id, ...tags.filter((tag) => tag.parentId === id).map((tag) => tag.id)]);
}
