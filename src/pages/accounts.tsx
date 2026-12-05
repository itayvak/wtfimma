import { useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import {
  Button,
  Card,
  CardContent,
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
  Progress,
  Tooltip,
  Typography,
  useSnackbar,
} from "anvilui";
import { AccountFormDialog } from "@/components/AccountFormDialog";
import { api } from "@/lib/client";
import { formatCurrency, plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import type { Account } from "@/lib/accounts";

export const getServerSideProps = requireUser;

type Action = "form" | "delete";

/** The user's own accounts, with create, edit and delete. */
export default function Accounts() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [error, setError] = useState("");
  // The dialogs' open state is separate from their target, so their text
  // stays right while they animate closed.
  const [action, setAction] = useState<Action | null>(null);
  const [target, setTarget] = useState<Account | null>(null);

  useEffect(() => {
    api<{ accounts: Account[] }>("/api/accounts")
      .then((data) => setAccounts(data.accounts))
      .catch((err: Error) => setError(err.message));
  }, []);

  /** Opens the form (account = null creates one) or the delete confirmation. */
  function start(next: Action, account: Account | null) {
    setTarget(account);
    setAction(next);
  }

  const closeAction = () => setAction(null);

  return (
    <>
      <Head>
        <title>Accounts · wtfimma</title>
      </Head>
      <div className="list-page">
        <div className="page-header">
          <Typography type="h4" as="h1">
            Accounts
          </Typography>
          <Button startIcon="add" onClick={() => start("form", null)}>
            New account
          </Button>
        </div>

        {error ? (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        ) : !accounts ? (
          <Progress value={null} aria-label="Loading accounts" />
        ) : accounts.length === 0 ? (
          <Card>
            <CardContent>
              You don&apos;t have any accounts yet. Create one for each bank account, card or wallet
              that you import transactions into.
            </CardContent>
          </Card>
        ) : (
          <List divided className="accounts-list">
            {accounts.map((account) => (
              <ListItem
                key={account.id}
                label={account.name}
                description={formatCurrency(account.currency)}
                end={
                  <div style={{ display: "flex" }}>
                    <Tooltip label="Edit script">
                      <IconButton
                        icon="code"
                        aria-label={`Edit ${account.name}'s import script`}
                        fillType="text"
                        color="container"
                        render={<Link href={`/accounts/${account.id}/script`} />}
                        nativeButton={false}
                      />
                    </Tooltip>
                    <Tooltip label="Edit">
                      <IconButton
                        icon="edit"
                        aria-label={`Edit ${account.name}`}
                        fillType="text"
                        color="container"
                        onClick={() => start("form", account)}
                      />
                    </Tooltip>
                    <Tooltip label="Delete">
                      <IconButton
                        icon="delete"
                        aria-label={`Delete ${account.name}`}
                        fillType="text"
                        color="container"
                        onClick={() => start("delete", account)}
                      />
                    </Tooltip>
                  </div>
                }
              />
            ))}
          </List>
        )}
      </div>

      <AccountFormDialog
        open={action === "form"}
        onClose={closeAction}
        account={target}
        defaultCurrency={accounts?.[0]?.currency}
        onSaved={(saved) =>
          setAccounts((list) =>
            [...(list ?? []).filter((a) => a.id !== saved.id), saved].sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
          )
        }
      />
      <DeleteAccountDialog
        open={action === "delete"}
        onClose={closeAction}
        account={target}
        onDeleted={(id) => setAccounts((list) => list?.filter((a) => a.id !== id) ?? null)}
      />
    </>
  );
}

function DeleteAccountDialog({
  open,
  onClose,
  account,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  account: Account | null;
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
    if (!account) return;
    setError("");
    setLoading(true);
    try {
      await api(`/api/accounts/${account.id}`, "DELETE");
      onDeleted(account.id);
      snackbar.show({ message: `Deleted ${account.name}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        <DialogTitle>Delete {account?.name}?</DialogTitle>
        <DialogDescription>
          {account?.transactionCount
            ? `This also deletes its ${plural(account.transactionCount, "transaction")}, including their notes and tags, and its import history.`
            : "This account has no transactions."}{" "}
          This can&apos;t be undone.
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
