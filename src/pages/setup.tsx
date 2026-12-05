import { useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import {
  Button,
  Card,
  CardContent,
  CardTitle,
  Field,
  FieldDescription,
  FieldError,
  Input,
  Typography,
} from "anvilui";
import { requireNoUsers } from "@/lib/session";
import { api } from "@/lib/client";
import { PASSWORD_MIN_LENGTH, USERNAME_PATTERN } from "@/lib/validation";

export const getServerSideProps = requireNoUsers;

/** First run: create the first user, who becomes the admin. */
export default function Setup() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (data.password !== data.confirm) return setError("The passwords don't match.");
    setError("");
    setLoading(true);
    try {
      await api("/api/auth/setup", "POST", {
        email: data.email,
        username: data.username,
        password: data.password,
      });
      await router.replace("/");
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <Head>
        <title>wtfimma</title>
      </Head>
      <Card fillType="filled" style={{ width: "min(420px, 100%)" }}>
        <CardTitle as="h1" type="h4">
          Welcome to WTFIMMA
        </CardTitle>
        <CardContent>
          <Typography type="body" style={{ marginBottom: "var(--avl-spacing-x6)" }}>
            Create the first account. It will be the admin, and can add everyone else.
          </Typography>
          <form onSubmit={onSubmit} className="form">
            <Field name="email">
              <Input label="Email" type="email" autoComplete="email" required autoFocus />
              <FieldError />
            </Field>
            <Field name="username">
              <Input
                label="Username"
                autoComplete="username"
                required
                pattern={USERNAME_PATTERN}
              />
              <FieldDescription>3–32 letters, numbers, dots, dashes or underscores.</FieldDescription>
              <FieldError match="valueMissing" />
              <FieldError match="patternMismatch">
                Use 3–32 letters, numbers, dots, dashes or underscores.
              </FieldError>
            </Field>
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
            <Field name="confirm">
              <Input label="Confirm password" type="password" autoComplete="new-password" required />
              <FieldError />
            </Field>
            {error && (
              <Card color="error" role="alert">
                <CardContent>{error}</CardContent>
              </Card>
            )}
            <Button type="submit" loading={loading} startIcon="person_add">
              Create admin account
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
