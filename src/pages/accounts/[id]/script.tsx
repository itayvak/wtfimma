import { useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Button,
  Card,
  CardContent,
  IconButton,
  Progress,
  Textarea,
  Tooltip,
  Typography,
  useSnackbar,
} from "anvilui";
import { api } from "@/lib/client";
import { requireUser } from "@/lib/session";
import { useUnsavedChangesWarning } from "@/lib/unsaved-changes";
import type { Account } from "@/lib/accounts";
import { IMPORT_SCRIPT_MAX_LENGTH } from "@/lib/validation";

export const getServerSideProps = requireUser;

/** Full-page editor for an account's import script. */
export default function ImportScript() {
  const id = String(useRouter().query.id);
  // Next.js keeps the page's state when only the id changes. The key resets it,
  // so one account's script can't be saved to another.
  return <ScriptEditor key={id} accountId={id} />;
}

function ScriptEditor({ accountId }: { accountId: string }) {
  const snackbar = useSnackbar();
  /** As last saved. */
  const [account, setAccount] = useState<Account | null>(null);
  const [script, setScript] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const unsaved = account !== null && script !== account.importScript;
  useUnsavedChangesWarning(unsaved);

  useEffect(() => {
    api<{ account: Account }>(`/api/accounts/${accountId}`)
      .then(({ account }) => {
        setAccount(account);
        setScript(account.importScript);
      })
      .catch((err: Error) => setError(err.message));
  }, [accountId]);

  async function save() {
    setError("");
    setSaving(true);
    try {
      const { account: saved } = await api<{ account: Account }>(
        `/api/accounts/${accountId}`,
        "PATCH",
        { importScript: script },
      );
      // Leaves the text alone, as it may have been edited while saving
      setAccount(saved);
      snackbar.show({ message: `Saved ${saved.name}'s import script` });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Head>
        <title>Import script · wtfimma</title>
      </Head>
      <div className="script-page">
        <div className="page-header">
          <div className="script-title">
            <Tooltip label="Back to accounts">
              <IconButton
                icon="arrow_back"
                aria-label="Back to accounts"
                fillType="text"
                color="container"
                render={<Link href="/accounts" />}
                nativeButton={false}
              />
            </Tooltip>
            <Typography type="h4" as="h1">
              {account ? `${account.name}: import script` : "Import script"}
            </Typography>
          </div>
          <Button startIcon="save" loading={saving} disabled={!unsaved} onClick={save}>
            Save
          </Button>
        </div>

        {error && (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        )}
        {account ? (
          <>
            <Typography>
              JavaScript that turns this account&apos;s files (CSV, Excel, PDF or anything else)
              into transactions. It runs in your browser, without network access.
            </Typography>
            <Textarea
              aria-label="Import script"
              className="script-editor"
              maxLength={IMPORT_SCRIPT_MAX_LENGTH}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              value={script}
              onValueChange={(value) => setScript(value)}
            />
          </>
        ) : (
          !error && <Progress value={null} aria-label="Loading the import script" />
        )}
      </div>
    </>
  );
}
