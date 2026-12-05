import { useEffect, useState } from "react";
import Head from "next/head";
import {
  Button,
  Card,
  CardContent,
  ContextMenu,
  ContextMenuTrigger,
  Dialog,
  DialogActions,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  HoldButton,
  IconButton,
  List,
  ListItem,
  Menu,
  MenuGroup,
  MenuItem,
  MenuPopup,
  MenuTrigger,
  Progress,
  Tooltip,
  Typography,
  useSnackbar,
} from "anvilui";
import { TagFormDialog } from "@/components/TagFormDialog";
import { TagRulesDialog } from "@/components/TagRulesDialog";
import { tagIndent, TagTreeLabel } from "@/components/TagTreeLabel";
import { api } from "@/lib/client";
import { requireUser } from "@/lib/session";
import { buildTagTree } from "@/lib/tag-tree";
import type { Tag } from "@/lib/tags";

export const getServerSideProps = requireUser;

type Action = "form" | "rules" | "delete";

/** The user's tags and sub-tags, with create, edit, auto-tag rules and delete. */
export default function Tags() {
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [error, setError] = useState("");
  // The dialogs' open state is separate from their target, so their text
  // stays right while they animate closed.
  const [action, setAction] = useState<Action | null>(null);
  const [target, setTarget] = useState<Tag | null>(null);
  const [newParentId, setNewParentId] = useState<number | null>(null);

  useEffect(() => {
    api<{ tags: Tag[] }>("/api/tags")
      .then((data) => setTags(data.tags))
      .catch((err: Error) => setError(err.message));
  }, []);

  /**
   * Opens the form (tag = null creates one, as a sub-tag of parentId if given)
   * or one of the dialogs for an existing tag.
   */
  function start(next: Action, tag: Tag | null, parentId: number | null = null) {
    setTarget(tag);
    setNewParentId(parentId);
    setAction(next);
  }

  const closeAction = () => setAction(null);

  const showSaved = (saved: Tag) =>
    setTags((list) => [...(list ?? []).filter((t) => t.id !== saved.id), saved]);

  return (
    <>
      <Head>
        <title>Tags · wtfimma</title>
      </Head>
      <div className="list-page">
        <div className="page-header">
          <Typography type="h4" as="h1">
            Tags
          </Typography>
          <Button startIcon="add" onClick={() => start("form", null)}>
            New tag
          </Button>
        </div>

        {error ? (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        ) : !tags ? (
          <Progress value={null} aria-label="Loading tags" />
        ) : tags.length === 0 ? (
          <Card>
            <CardContent>
              You don&apos;t have any tags yet. Create some, then add them to transactions on the
              Transactions page.
            </CardContent>
          </Card>
        ) : (
          <List divided className="tags-list">
            {buildTagTree(tags).map((node) => {
              const { tag, depth } = node;
              return (
                // Right-click a row for the same actions as its ⋮ menu
                <ContextMenu key={tag.id}>
                  <ListItem
                    render={<ContextMenuTrigger />}
                    label={
                      <div style={tagIndent(depth)}>
                        <TagTreeLabel node={node} />
                      </div>
                    }
                    end={
                      <div style={{ display: "flex" }}>
                        {tag.parentId === null && (
                          <Tooltip label="Add sub-tag">
                            <IconButton
                              icon="add"
                              aria-label={`Add a sub-tag to ${tag.name}`}
                              fillType="text"
                              color="container"
                              onClick={() => start("form", null, tag.id)}
                            />
                          </Tooltip>
                        )}
                        <Menu>
                          <Tooltip label="More">
                            <MenuTrigger
                              render={
                                <IconButton
                                  icon="more_vert"
                                  aria-label={`More actions for ${tag.name}`}
                                  fillType="text"
                                  color="container"
                                />
                              }
                            />
                          </Tooltip>
                          <TagActions tag={tag} start={start} align="end" />
                        </Menu>
                      </div>
                    }
                  />
                  <TagActions tag={tag} start={start} />
                </ContextMenu>
              );
            })}
          </List>
        )}
      </div>

      <TagFormDialog
        open={action === "form"}
        onClose={closeAction}
        tag={target}
        tags={tags ?? []}
        defaultParentId={newParentId}
        onSaved={showSaved}
      />
      <TagRulesDialog
        open={action === "rules"}
        onClose={closeAction}
        tag={target}
        onSaved={showSaved}
      />
      <DeleteTagDialog
        open={action === "delete"}
        onClose={closeAction}
        tag={target}
        onDeleted={({ id }) =>
          setTags(
            (list) =>
              list
                ?.filter((t) => t.id !== id)
                // As on the server, its sub-tags become top-level tags
                .map((t) => (t.parentId === id ? { ...t, parentId: null } : t)) ?? null,
          )
        }
      />
    </>
  );
}

/** The actions for a tag, in its ⋮ menu or right-click menu. */
function TagActions({
  tag,
  start,
  align,
}: {
  tag: Tag;
  start: (action: Action, tag: Tag) => void;
  align?: "start" | "end";
}) {
  return (
    <MenuPopup align={align}>
      <MenuGroup>
        <MenuItem startIcon="rule" onClick={() => start("rules", tag)}>
          Auto-tag rules
        </MenuItem>
        <MenuItem startIcon="edit" onClick={() => start("form", tag)}>
          Edit
        </MenuItem>
      </MenuGroup>
      <MenuGroup>
        <MenuItem startIcon="delete" onClick={() => start("delete", tag)}>
          Delete
        </MenuItem>
      </MenuGroup>
    </MenuPopup>
  );
}

function DeleteTagDialog({
  open,
  onClose,
  tag,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  tag: Tag | null;
  onDeleted: (tag: Tag) => void;
}) {
  const snackbar = useSnackbar();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setLoading(false);
  }, [open]);

  async function remove() {
    if (!tag) return;
    setError("");
    setLoading(true);
    try {
      await api(`/api/tags/${tag.id}`, "DELETE");
      onDeleted(tag);
      snackbar.show({ message: `Deleted ${tag.name}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        <DialogTitle>Delete {tag?.name}?</DialogTitle>
        <DialogDescription>
          It will be removed from every transaction that has it. The transactions themselves
          won&apos;t be deleted, and any sub-tags will become top-level tags. This can&apos;t be
          undone.
        </DialogDescription>
        {error && (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        )}
        <DialogActions>
          <DialogClose render={<Button fillType="text" />}>Cancel</DialogClose>
          <HoldButton color="error" startIcon="delete" disabled={loading} onConfirm={remove}>
            Hold to delete
          </HoldButton>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}
