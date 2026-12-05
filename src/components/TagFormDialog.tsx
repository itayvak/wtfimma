import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogActions,
  DialogClose,
  DialogPopup,
  DialogTitle,
  Field,
  FieldError,
  Input,
  Select,
  SelectItem,
  useSnackbar,
} from "anvilui";
import { api } from "@/lib/client";
import { byName } from "@/lib/format";
import { randomTagColor, TAG_COLORS } from "@/lib/tag-colors";
import type { Tag } from "@/lib/tags";
import { TAG_NAME_MAX_LENGTH } from "@/lib/validation";

const NO_PARENT = "none";

/** Create a tag (tag = null) or edit one: its name, and its parent or color. */
export function TagFormDialog({
  open,
  onClose,
  tag,
  tags,
  defaultParentId = null,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  tag: Tag | null;
  /** All of the user's tags, to choose a parent from. */
  tags: Tag[];
  /** A new tag's parent, unless the user chooses another. Has to be a top-level tag. */
  defaultParentId?: number | null;
  onSaved: (tag: Tag) => void;
}) {
  const snackbar = useSnackbar();
  /** NO_PARENT or a tag's id. */
  const [parent, setParent] = useState(NO_PARENT);
  /** Only shown for top-level tags. Sub-tags still have one, in case they become top-level. */
  const [color, setColor] = useState(TAG_COLORS[0].value);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Bumped on open so the uncontrolled field resets.
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    setParent(String((tag ? tag.parentId : defaultParentId) ?? NO_PARENT));
    // New tags start with different colors, so they can be told apart.
    setColor(tag?.color ?? randomTagColor());
    setError("");
    setLoading(false);
    setFormKey((k) => k + 1);
  }, [open]);

  const hasSubTags = tag !== null && tags.some((t) => t.parentId === tag.id);
  const parentItems = [
    { value: NO_PARENT, label: "None" },
    // Sub-tags can't have sub-tags
    ...tags
      .filter((t) => t.parentId === null && t.id !== tag?.id)
      .sort(byName)
      .map((t) => ({ value: String(t.id), label: t.name })),
  ];

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { name } = Object.fromEntries(new FormData(event.currentTarget));
    const body = { name, color, parentId: parent === NO_PARENT ? null : Number(parent) };
    setError("");
    setLoading(true);
    try {
      const { tag: saved } = tag
        ? await api<{ tag: Tag }>(`/api/tags/${tag.id}`, "PATCH", body)
        : await api<{ tag: Tag }>("/api/tags", "POST", body);
      onSaved(saved);
      snackbar.show({ message: tag ? `Saved ${saved.name}` : `Created ${saved.name}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        <form key={formKey} onSubmit={onSubmit} className="form">
          <DialogTitle>{tag ? `Edit ${tag.name}` : "New tag"}</DialogTitle>
          <Field name="name">
            <Input
              label="Name"
              required
              maxLength={TAG_NAME_MAX_LENGTH}
              defaultValue={tag?.name}
              autoComplete="off"
              autoFocus
            />
            <FieldError />
          </Field>
          <Select
            label="Parent tag"
            items={parentItems}
            value={parent}
            disabled={hasSubTags}
            onValueChange={(value) => value && setParent(value)}
          >
            {parentItems.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </Select>
          {hasSubTags && (
            <p className="import-hint">A tag that has sub-tags can&apos;t be a sub-tag itself.</p>
          )}
          {/* Sub-tags get a shade of their parent's color instead */}
          {parent === NO_PARENT && (
            <fieldset className="plain-fieldset">
              <legend>Color</legend>
              <div className="color-swatches">
                {TAG_COLORS.map(({ name, value }) => (
                  <input
                    key={value}
                    type="radio"
                    name="color"
                    className="color-swatch"
                    aria-label={name}
                    title={name}
                    style={{ backgroundColor: value }}
                    checked={color === value}
                    onChange={() => setColor(value)}
                  />
                ))}
              </div>
              <label className="custom-color">
                <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
                Custom color
              </label>
            </fieldset>
          )}
          {error && (
            <Card color="error" role="alert">
              <CardContent>{error}</CardContent>
            </Card>
          )}
          <DialogActions>
            <DialogClose render={<Button fillType="text" />}>Cancel</DialogClose>
            <Button type="submit" loading={loading}>
              {tag ? "Save" : "Create"}
            </Button>
          </DialogActions>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
