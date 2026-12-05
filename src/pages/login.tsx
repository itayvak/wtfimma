import { useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { Button, Card, CardContent, CardTitle, Field, FieldError, Input } from "anvilui";
import { requireLoggedOut } from "@/lib/session";
import { api } from "@/lib/client";

export const getServerSideProps = requireLoggedOut;

export default function Login() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setLoading(true);
    try {
      await api("/api/auth/login", "POST", { login: data.login, password: data.password });
      await router.replace("/");
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <Head>
        <title>Log in · wtfimma</title>
      </Head>
      <Card fillType="filled" style={{ width: "min(420px, 100%)" }}>
        <CardTitle as="h1" type="h4">
          Log in
        </CardTitle>
        <CardContent>
          <form onSubmit={onSubmit} className="form">
            <Field name="login">
              <Input label="Username or email" autoComplete="username" required autoFocus />
              <FieldError />
            </Field>
            <Field name="password">
              <Input label="Password" type="password" autoComplete="current-password" required />
              <FieldError />
            </Field>
            {error && (
              <Card color="error" role="alert">
                <CardContent>{error}</CardContent>
              </Card>
            )}
            <Button type="submit" loading={loading} startIcon="login">
              Log in
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
