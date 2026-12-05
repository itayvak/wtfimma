import { useEffect, useState } from "react";
import {
  Avatar,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogActions,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  HoldButton,
  IconButton,
  Input,
  Menu,
  MenuGroup,
  MenuItem,
  MenuPopup,
  MenuTrigger,
  Progress,
  Switch,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  useSnackbar,
} from "anvilui";
import { avatarName } from "@/lib/avatar";
import { api } from "@/lib/client";
import type { PublicUser } from "@/lib/users";
import { PASSWORD_MIN_LENGTH, USERNAME_PATTERN } from "@/lib/validation";

type Action = "create" | "edit" | "password" | "delete";

const visuallyHidden: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
};

/** Admin-only dialog: the table of users, with create, edit, reset password and delete. */
export function UsersDialog({
  open,
  onOpenChange,
  currentUser,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUser: PublicUser;
}) {
  const [users, setUsers] = useState<PublicUser[] | null>(null);
  const [loadError, setLoadError] = useState("");
  // The action dialog's open state is separate from its target, so the
  // dialog's text stays right while it animates closed.
  const [action, setAction] = useState<Action | null>(null);
  const [target, setTarget] = useState<PublicUser | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoadError("");
    api<{ users: PublicUser[] }>("/api/users")
      .then((data) => setUsers(data.users))
      .catch((err: Error) => setLoadError(err.message));
  }, [open]);

  function start(next: Action, user: PublicUser | null) {
    setTarget(user);
    setAction(next);
  }

  const closeAction = () => setAction(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup style={{ width: "min(860px, calc(100vw - 32px))", maxWidth: "none" }}>
        <DialogTitle>Users</DialogTitle>
        <DialogDescription>Only admins can see this list and create accounts.</DialogDescription>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button startIcon="person_add" onClick={() => start("create", null)}>
            Create user
          </Button>
        </div>

        {loadError ? (
          <Card color="error" role="alert">
            <CardContent>{loadError}</CardContent>
          </Card>
        ) : !users ? (
          <Progress value={null} aria-label="Loading users" />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <Table>
              <TableCaption>
                {users.length} {users.length === 1 ? "user" : "users"}
              </TableCaption>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Username</TableHeaderCell>
                  <TableHeaderCell>Email</TableHeaderCell>
                  <TableHeaderCell>Role</TableHeaderCell>
                  <TableHeaderCell>Created</TableHeaderCell>
                  <TableHeaderCell>
                    <span style={visuallyHidden}>Actions</span>
                  </TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {users.map((user) => {
                  const isMe = user.id === currentUser.id;
                  return (
                    <TableRow key={user.id}>
                      <TableCell>
                        {/* The avatar is hidden from screen readers, as the name is next to it */}
                        <span className="user-cell">
                          <Avatar
                            name={avatarName(user.username)}
                            src={user.avatarUrl ?? undefined}
                            size="small"
                            aria-hidden
                          />
                          <span>
                            {user.username}
                            {isMe && " (you)"}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell>{user.email}</TableCell>
                      <TableCell>{user.isAdmin ? "Admin" : "User"}</TableCell>
                      <TableCell>{new Date(user.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell style={{ textAlign: "end" }}>
                        <Menu>
                          <MenuTrigger
                            render={
                              <IconButton
                                icon="more_vert"
                                aria-label={`Actions for ${user.username}`}
                                fillType="text"
                                color="container"
                              />
                            }
                          />
                          <MenuPopup align="end">
                            <MenuGroup>
                              <MenuItem startIcon="edit" onClick={() => start("edit", user)}>
                                Edit
                              </MenuItem>
                              <MenuItem startIcon="lock_reset" onClick={() => start("password", user)}>
                                Reset password
                              </MenuItem>
                            </MenuGroup>
                            <MenuGroup>
                              <MenuItem
                                startIcon="delete"
                                disabled={isMe}
                                onClick={() => start("delete", user)}
                              >
                                {isMe ? "Can't delete yourself" : "Delete"}
                              </MenuItem>
                            </MenuGroup>
                          </MenuPopup>
                        </Menu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        <DialogActions>
          <DialogClose render={<Button fillType="text" />}>Close</DialogClose>
        </DialogActions>

        {/* Nested inside the popup so they stack on top of it */}
        <UserFormDialog
          open={action === "create" || action === "edit"}
          onClose={closeAction}
          user={action === "create" ? null : target}
          isSelf={target?.id === currentUser.id}
          onSaved={(saved) =>
            setUsers((list) =>
              list?.some((u) => u.id === saved.id)
                ? list.map((u) => (u.id === saved.id ? saved : u))
                : [...(list ?? []), saved],
            )
          }
        />
        <ResetPasswordDialog open={action === "password"} onClose={closeAction} user={target} />
        <DeleteUserDialog
          open={action === "delete"}
          onClose={closeAction}
          user={target}
          onDeleted={(id) => setUsers((list) => list?.filter((u) => u.id !== id) ?? null)}
        />
      </DialogPopup>
    </Dialog>
  );
}

function ErrorCard({ message }: { message: string }) {
  if (!message) return null;
  return (
    <Card color="error" role="alert">
      <CardContent>{message}</CardContent>
    </Card>
  );
}

/** Create a user (user = null) or edit one. */
function UserFormDialog({
  open,
  onClose,
  user,
  isSelf,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  user: PublicUser | null;
  isSelf: boolean;
  onSaved: (user: PublicUser) => void;
}) {
  const snackbar = useSnackbar();
  const [isAdmin, setIsAdmin] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setIsAdmin(user?.isAdmin ?? false);
    setError("");
    setLoading(false);
  }, [open, user]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setLoading(true);
    try {
      const body = { email: data.email, username: data.username, isAdmin };
      const { user: saved } = user
        ? await api<{ user: PublicUser }>(`/api/users/${user.id}`, "PATCH", body)
        : await api<{ user: PublicUser }>("/api/users", "POST", { ...body, password: data.password });
      onSaved(saved);
      snackbar.show({ message: user ? `Saved ${saved.username}` : `Created ${saved.username}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        {/* key resets the uncontrolled fields for each user */}
        <form key={user?.id ?? "new"} onSubmit={onSubmit} className="form">
          <DialogTitle>{user ? `Edit ${user.username}` : "Create user"}</DialogTitle>
          <Field name="email">
            <Input label="Email" type="email" required defaultValue={user?.email} autoFocus />
            <FieldError />
          </Field>
          <Field name="username">
            <Input label="Username" required pattern={USERNAME_PATTERN} defaultValue={user?.username} />
            <FieldError match="valueMissing" />
            <FieldError match="patternMismatch">
              Use 3–32 letters, numbers, dots, dashes or underscores.
            </FieldError>
          </Field>
          {!user && (
            <Field name="password">
              <Input
                label="Password"
                type="password"
                autoComplete="new-password"
                required
                minLength={PASSWORD_MIN_LENGTH}
              />
              <FieldDescription>At least {PASSWORD_MIN_LENGTH} characters.</FieldDescription>
              <FieldError />
            </Field>
          )}
          <label style={{ display: "flex", gap: "var(--avl-spacing-x2)", alignItems: "center" }}>
            <Switch checked={isAdmin} onCheckedChange={setIsAdmin} disabled={isSelf} />
            Admin{isSelf && " (you can't remove your own admin role)"}
          </label>
          <ErrorCard message={error} />
          <DialogActions>
            <DialogClose render={<Button fillType="text" />}>Cancel</DialogClose>
            <Button type="submit" loading={loading}>
              {user ? "Save" : "Create"}
            </Button>
          </DialogActions>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function ResetPasswordDialog({
  open,
  onClose,
  user,
}: {
  open: boolean;
  onClose: () => void;
  user: PublicUser | null;
}) {
  const snackbar = useSnackbar();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setLoading(false);
  }, [open]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (data.password !== data.confirm) return setError("The passwords don't match.");
    setError("");
    setLoading(true);
    try {
      await api(`/api/users/${user.id}/password`, "POST", { password: data.password });
      snackbar.show({ message: `Password reset for ${user.username}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        <form key={user?.id} onSubmit={onSubmit} className="form">
          <DialogTitle>Reset password for {user?.username}</DialogTitle>
          <DialogDescription>
            They&apos;ll be logged out everywhere and will need the new password to log in.
          </DialogDescription>
          <Field name="password">
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              autoFocus
            />
            <FieldDescription>At least {PASSWORD_MIN_LENGTH} characters.</FieldDescription>
            <FieldError />
          </Field>
          <Field name="confirm">
            <Input label="Confirm new password" type="password" autoComplete="new-password" required />
            <FieldError />
          </Field>
          <ErrorCard message={error} />
          <DialogActions>
            <DialogClose render={<Button fillType="text" />}>Cancel</DialogClose>
            <Button type="submit" loading={loading}>
              Reset password
            </Button>
          </DialogActions>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function DeleteUserDialog({
  open,
  onClose,
  user,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  user: PublicUser | null;
  onDeleted: (id: number) => void;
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
    if (!user) return;
    setError("");
    setLoading(true);
    try {
      await api(`/api/users/${user.id}`, "DELETE");
      onDeleted(user.id);
      snackbar.show({ message: `Deleted ${user.username}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        <DialogTitle>Delete {user?.username}?</DialogTitle>
        <DialogDescription>Their account will be removed. This can&apos;t be undone.</DialogDescription>
        <ErrorCard message={error} />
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
