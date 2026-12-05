import { useRef, useState } from "react";
import { useRouter } from "next/router";
import {
  Avatar,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogActions,
  DialogClose,
  DialogPopup,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  Input,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  useSnackbar,
} from "anvilui";
import { avatarName, shrinkAvatar } from "@/lib/avatar";
import { api } from "@/lib/client";
import type { PublicUser } from "@/lib/users";
import { PASSWORD_MIN_LENGTH, USERNAME_PATTERN } from "@/lib/validation";

/** The logged-in user's own settings: profile picture, email, username and password. */
export function SettingsDialog({
  open,
  onOpenChange,
  user,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: PublicUser;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup style={{ width: "min(480px, calc(100vw - 32px))" }}>
        <DialogTitle>Settings</DialogTitle>
        {/* Rendered only while open, so its state starts fresh each time */}
        <SettingsTabs user={user} />
        <DialogActions>
          <DialogClose render={<Button fillType="text" />}>Close</DialogClose>
        </DialogActions>
      </DialogPopup>
    </Dialog>
  );
}

function SettingsTabs({ user }: { user: PublicUser }) {
  const router = useRouter();
  const snackbar = useSnackbar();

  const [profileError, setProfileError] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setProfileError("");
    setProfileSaving(true);
    try {
      await api("/api/me", "PATCH", { email: data.email, username: data.username });
      // Re-run getServerSideProps so the page shows the new username.
      await router.replace(router.asPath, undefined, { scroll: false });
      snackbar.show({ message: "Profile saved" });
    } catch (err) {
      setProfileError((err as Error).message);
    } finally {
      setProfileSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (data.newPassword !== data.confirm) return setPasswordError("The new passwords don't match.");
    setPasswordError("");
    setPasswordSaving(true);
    try {
      await api("/api/me/password", "POST", {
        currentPassword: data.currentPassword,
        newPassword: data.newPassword,
      });
      form.reset();
      snackbar.show({ message: "Password changed. Your other sessions were logged out." });
    } catch (err) {
      setPasswordError((err as Error).message);
    } finally {
      setPasswordSaving(false);
    }
  }

  const panelStyle = { paddingBlock: "var(--avl-spacing-x4)" };

  return (
    <Tabs defaultValue="profile">
      <TabsList>
        <TabsTab value="profile" icon="person">
          Profile
        </TabsTab>
        <TabsTab value="password" icon="lock">
          Password
        </TabsTab>
      </TabsList>

      {/* keepMounted keeps what was typed when switching tabs */}
      <TabsPanel value="profile" keepMounted style={panelStyle}>
        <AvatarPicker user={user} />
        <form onSubmit={saveProfile} className="form">
          <Field name="email">
            <Input label="Email" type="email" autoComplete="email" required defaultValue={user.email} />
            <FieldError />
          </Field>
          <Field name="username">
            <Input
              label="Username"
              autoComplete="username"
              required
              pattern={USERNAME_PATTERN}
              defaultValue={user.username}
            />
            <FieldDescription>3–32 letters, numbers, dots, dashes or underscores.</FieldDescription>
            <FieldError match="valueMissing" />
            <FieldError match="patternMismatch">
              Use 3–32 letters, numbers, dots, dashes or underscores.
            </FieldError>
          </Field>
          {profileError && (
            <Card color="error" role="alert">
              <CardContent>{profileError}</CardContent>
            </Card>
          )}
          <Button type="submit" loading={profileSaving} style={{ justifySelf: "end" }}>
            Save
          </Button>
        </form>
      </TabsPanel>

      <TabsPanel value="password" keepMounted style={panelStyle}>
        <form onSubmit={changePassword} className="form">
          <Field name="currentPassword">
            <Input label="Current password" type="password" autoComplete="current-password" required />
            <FieldError />
          </Field>
          <Field name="newPassword">
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
            />
            <FieldDescription>At least {PASSWORD_MIN_LENGTH} characters.</FieldDescription>
            <FieldError />
          </Field>
          <Field name="confirm">
            <Input label="Confirm new password" type="password" autoComplete="new-password" required />
            <FieldError />
          </Field>
          {passwordError && (
            <Card color="error" role="alert">
              <CardContent>{passwordError}</CardContent>
            </Card>
          )}
          <Button type="submit" loading={passwordSaving} style={{ justifySelf: "end" }}>
            Change password
          </Button>
        </form>
      </TabsPanel>
    </Tabs>
  );
}

/** Changes or removes the profile picture right away, apart from the profile form. */
function AvatarPicker({ user }: { user: PublicUser }) {
  const router = useRouter();
  const snackbar = useSnackbar();
  const fileInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState("");

  async function save(action: "upload" | "remove", file?: File) {
    setError("");
    setSaving(action);
    try {
      if (file) await api("/api/me/avatar", "POST", { image: await shrinkAvatar(file) });
      else await api("/api/me/avatar", "DELETE");
      // Re-run getServerSideProps so the new picture shows everywhere.
      await router.replace(router.asPath, undefined, { scroll: false });
      snackbar.show({ message: file ? "Picture saved" : "Picture removed" });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="avatar-picker">
      <div className="avatar-picker-row">
        <Avatar name={avatarName(user.username)} src={user.avatarUrl ?? undefined} size="big" />
        <Button
          fillType="outlined"
          startIcon="add_a_photo"
          loading={saving === "upload"}
          disabled={saving === "remove"}
          onClick={() => fileInput.current?.click()}
        >
          {user.avatarUrl ? "Change picture" : "Add picture"}
        </Button>
        {user.avatarUrl && (
          <Button
            fillType="text"
            color="error"
            loading={saving === "remove"}
            disabled={saving === "upload"}
            onClick={() => save("remove")}
          >
            Remove
          </Button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = ""; // so picking the same file again still fires
            if (file) save("upload", file);
          }}
        />
      </div>
      {error && (
        <Card color="error" role="alert">
          <CardContent>{error}</CardContent>
        </Card>
      )}
    </div>
  );
}
