import { useEffect, useState } from "react";
import Head from "next/head";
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
  Progress,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tooltip,
  Typography,
  useSnackbar,
} from "anvilui";
import { api } from "@/lib/client";
import { formatDateTime, formatPeriod, plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import type { Account } from "@/lib/accounts";
import type { ImportBatch } from "@/lib/imports";

export const getServerSideProps = requireUser;

/** The user's past imports, newest first, which can be deleted with their transactions. */
export default function Imports() {
  const [imports, setImports] = useState<ImportBatch[] | null>(null);
  const [accountNames, setAccountNames] = useState<Map<number, string>>(new Map());
  const [error, setError] = useState("");
  // The dialog's open state is separate from its target, so its text stays
  // right while it animates closed.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [target, setTarget] = useState<ImportBatch | null>(null);

  useEffect(() => {
    let current = true;
    setError("");
    Promise.all([
      api<{ imports: ImportBatch[] }>("/api/imports"),
      api<{ accounts: Account[] }>("/api/accounts"),
    ])
      .then(([{ imports }, { accounts }]) => {
        if (!current) return;
        setImports(imports);
        setAccountNames(new Map(accounts.map((a) => [a.id, a.name])));
      })
      .catch((err: Error) => current && setError(err.message));
    return () => {
      current = false;
    };
  }, []);

  return (
    <>
      <Head>
        <title>Imports · wtfimma</title>
      </Head>
      <div className="table-page">
        <div className="page-header">
          <Typography type="h4" as="h1">
            Imports
          </Typography>
        </div>

        {error && (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        )}

        {!imports ? (
          !error && <Progress value={null} aria-label="Loading imports" />
        ) : imports.length === 0 ? (
          <Card>
            <CardContent>
              You haven&apos;t imported anything yet. You can import files on the Transactions page.
            </CardContent>
          </Card>
        ) : (
          <div className="table-scroll">
            <Table className="data-table">
              <TableCaption>{plural(imports.length, "import")}</TableCaption>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Imported</TableHeaderCell>
                  <TableHeaderCell>File</TableHeaderCell>
                  <TableHeaderCell>Account</TableHeaderCell>
                  <TableHeaderCell>Dates in file</TableHeaderCell>
                  <TableHeaderCell style={{ textAlign: "end" }}>Added</TableHeaderCell>
                  <TableHeaderCell style={{ textAlign: "end" }}>Skipped</TableHeaderCell>
                  <TableHeaderCell>
                    <span className="visually-hidden">Actions</span>
                  </TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {imports.map((batch) => (
                  <TableRow key={batch.id}>
                    <TableCell className="cell-nowrap">{formatDateTime(batch.createdAt)}</TableCell>
                    <TableCell className="cell-description">{batch.fileName}</TableCell>
                    <TableCell>{accountNames.get(batch.accountId)}</TableCell>
                    <TableCell className="cell-nowrap">
                      {formatPeriod(batch.periodStart, batch.periodEnd)}
                    </TableCell>
                    <TableCell className="cell-amount">{batch.importedCount.toLocaleString()}</TableCell>
                    <TableCell className="cell-amount">{batch.duplicateCount.toLocaleString()}</TableCell>
                    <TableCell style={{ textAlign: "end" }}>
                      <Tooltip label="Delete">
                        <IconButton
                          icon="delete"
                          aria-label={`Delete the import of ${batch.fileName} from ${formatDateTime(batch.createdAt)}`}
                          fillType="text"
                          color="container"
                          onClick={() => {
                            setTarget(batch);
                            setDeleteOpen(true);
                          }}
                        />
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <DeleteImportDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        batch={target}
        onDeleted={(id) => setImports((list) => list?.filter((b) => b.id !== id) ?? null)}
      />
    </>
  );
}

function DeleteImportDialog({
  open,
  onClose,
  batch,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  batch: ImportBatch | null;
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
    if (!batch) return;
    setError("");
    setLoading(true);
    try {
      await api(`/api/imports/${batch.id}`, "DELETE");
      onDeleted(batch.id);
      snackbar.show({
        message: `Deleted ${batch.fileName} and ${plural(batch.importedCount, "transaction")}`,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        <DialogTitle>Delete this import?</DialogTitle>
        {batch && (
          <DialogDescription style={{ overflowWrap: "anywhere" }}>
            This deletes the import of {batch.fileName} from {formatDateTime(batch.createdAt)} and the{" "}
            {plural(batch.importedCount, "transaction")} it added, including their notes and tags.
            This can&apos;t be undone.
          </DialogDescription>
        )}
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
