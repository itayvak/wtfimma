import {
  Button,
  Checkbox,
  FilterChip,
  IconButton,
  Popover,
  PopoverClose,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "anvilui";
import type { TagNode } from "@/lib/tag-tree";
import type { Transaction } from "@/lib/transactions";
import { tagChipColors } from "./TagChip";
import { tagIndent, TagTreeLabel } from "./TagTreeLabel";

/** A transaction's tags, which filter the table when clicked, and a button to choose them. */
export function TransactionTags({
  transaction,
  tagTree,
  activeTagId,
  onFilter,
  onChange,
  onCreate,
  onClose,
}: {
  transaction: Transaction;
  /** All of the user's tags. */
  tagTree: TagNode[];
  /** The tag the table is filtered by. */
  activeTagId: number | null;
  /** Filters the table by a tag, or stops filtering (null). */
  onFilter: (tagId: number | null) => void;
  onChange: (tagId: number, assigned: boolean) => void;
  /** Opens the form for a new tag for this transaction. */
  onCreate: () => void;
  /** Called when the checklist closes. */
  onClose: () => void;
}) {
  return (
    <div className="transaction-tags">
      {tagTree
        .filter(({ tag }) => transaction.tagIds.includes(tag.id))
        .map(({ tag, color }) => (
          <FilterChip
            key={tag.id}
            size="small"
            className="tag-chip"
            style={tagChipColors(color)}
            aria-label={`Filter by ${tag.name}`}
            pressed={tag.id === activeTagId}
            onPressedChange={(pressed) => onFilter(pressed ? tag.id : null)}
          >
            {tag.name}
          </FilterChip>
        ))}
      <Popover onOpenChange={(open) => !open && onClose()}>
        <PopoverTrigger
          render={
            <IconButton
              icon="new_label"
              aria-label={`Edit tags of ${transaction.description}`}
              size="small"
              fillType="text"
              color="container"
            />
          }
        />
        <PopoverPopup align="start" className="tag-picker">
          <PopoverTitle>Tags</PopoverTitle>
          {tagTree.length === 0 ? (
            <p>You don&apos;t have any tags yet.</p>
          ) : (
            <div className="tag-options">
              {tagTree.map((node) => (
                <label key={node.tag.id} style={tagIndent(node.depth)}>
                  <Checkbox
                    checked={transaction.tagIds.includes(node.tag.id)}
                    onCheckedChange={(checked) => onChange(node.tag.id, checked)}
                  />
                  <TagTreeLabel node={node} />
                </label>
              ))}
            </div>
          )}
          <PopoverClose render={<Button fillType="text" startIcon="add" />} onClick={onCreate}>
            New tag
          </PopoverClose>
        </PopoverPopup>
      </Popover>
    </div>
  );
}
