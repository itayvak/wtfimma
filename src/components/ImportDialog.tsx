import { useEffect, useRef, useState } from "react";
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
  FileInput,
  Icon,
  IconButton,
  Progress,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  useSnackbar,
} from "anvilui";
import type { MaterialSymbol } from "anvilui";
import { api } from "@/lib/client";
import { formatDate, plural } from "@/lib/format";
import type { ImportFile } from "@/lib/file-contents";
import { hashFile, runImportScript } from "@/lib/import-runner";
import { formatAmount } from "@/lib/money";
import type { Account } from "@/lib/accounts";
import type { ImportBatch, ImportPreview, ImportRequest, PreviewRow } from "@/lib/imports";
import { AccountFormDialog } from "./AccountFormDialog";

// Files are read in the browser's memory. Only the script's output is sent to
// the server, which has its own limit.
const MAX_FILE_BYTES = 20 * 1024 * 1024;
// Rendering thousands of rows makes the dialog sluggish; the counts stay exact.
const MAX_SHOWN_ROWS = 500;

type Step = "upload" | "review";
type Filter = "all" | PreviewRow["status"];

const STATUS: Record<PreviewRow["status"], { label: string; icon: MaterialSymbol }> = {
  new: { label: "New", icon: "add_circle" },
  duplicate: { label: "Already imported", icon: "content_copy" },
  error: { label: "Error", icon: "error" },
};

/**
 * Import transactions from a file in two steps: pick an account and a file,
 * then review every parsed row before anything is saved.
 */
export function ImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after an import is saved, and with null after one is undone. */
  onImported?: (batch: ImportBatch | null) => void;
}) {
  const snackbar = useSnackbar();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  // Kept between openings, so the next import defaults to the same account.
  const [accountId, setAccountId] = useState<number | null>(null);
  // What the file field shows, and its contents once read
  const [picked, setPicked] = useState<File[]>([]);
  const [file, setFile] = useState<ImportFile | null>(null);
  // Exactly what the review shows. This is what gets saved, without running
  // the script again.
  const [reviewed, setReviewed] = useState<ImportRequest | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [step, setStep] = useState<Step>("upload");
  const [filter, setFilter] = useState<Filter>("all");
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState("");
  const [newAccountOpen, setNewAccountOpen] = useState(false);
  // Only the latest preview request may update the dialog.
  const previewRequest = useRef(0);
  // The last import's "Undo" snackbar.
  const undoSnackbar = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // A leftover Undo would be easy to mistake for the next import's, and on
    // phones it covers the dialog's buttons.
    if (undoSnackbar.current) snackbar.close(undoSnackbar.current);
    undoSnackbar.current = null;
    previewRequest.current++;
    setStep("upload");
    setPicked([]);
    setFile(null);
    setReviewed(null);
    setPreview(null);
    setError("");
    setParsing(false);
    setCommitting(false);
    api<{ accounts: Account[] }>("/api/accounts")
      .then(({ accounts }) => {
        setAccounts(accounts);
        setAccountId((id) =>
          accounts.some((a) => a.id === id) ? id : accounts.length === 1 ? accounts[0].id : null,
        );
      })
      .catch((err: Error) => setError(err.message));
  }, [open]);

  const account = accounts?.find((a) => a.id === accountId) ?? null;

  async function runPreview(target: Account | null, selected: ImportFile | null) {
    if (!target || !selected) return;
    const request = ++previewRequest.current;
    setParsing(true);
    setError("");
    try {
      const transactions = await runImportScript(target.importScript, selected);
      if (request !== previewRequest.current) return;
      const result: ImportRequest = {
        accountId: target.id,
        fileName: selected.name,
        fileHash: hashFile(selected.bytes),
        transactions,
      };
      const { preview } = await api<{ preview: ImportPreview }>("/api/imports/preview", "POST", {
        ...result,
        // Only needed for saving
        transactions: transactions.map((t) => ({ ...t, raw: null })),
      });
      if (request !== previewRequest.current) return;
      setReviewed(result);
      setPreview(preview);
      setFilter(preview.errorCount ? "error" : "all");
      setStep("review");
    } catch (err) {
      if (request === previewRequest.current) setError((err as Error).message);
    } finally {
      if (request === previewRequest.current) setParsing(false);
    }
  }

  async function chooseFile(files: File[]) {
    const chosen = files[0];
    setError("");
    if (!chosen) {
      setPicked([]);
      setFile(null);
      return;
    }
    if (chosen.size > MAX_FILE_BYTES) {
      setPicked([]);
      setFile(null);
      return setError(`${chosen.name} is too large. Files can be at most 20 MB.`);
    }
    setPicked([chosen]);
    const selected = { name: chosen.name, bytes: await chosen.arrayBuffer() };
    setFile(selected);
    if (accountId === null) {
      setError(
        accounts?.length === 0
          ? "Create an account for these transactions first."
          : "Choose the account these transactions belong to.",
      );
    }
    runPreview(account, selected);
  }

  function chooseAccount(next: Account | null) {
    setAccountId(next?.id ?? null);
    runPreview(next, file);
  }

  async function undo(batch: ImportBatch) {
    try {
      await api(`/api/imports/${batch.id}`, "DELETE");
      onImported?.(null);
      snackbar.show({ message: `Import undone: removed ${plural(batch.importedCount, "transaction")}` });
    } catch (err) {
      snackbar.show({ message: `Couldn't undo the import: ${(err as Error).message}`, closeButton: true });
    }
  }

  async function commit() {
    if (!reviewed) return;
    setCommitting(true);
    setError("");
    try {
      const { batch } = await api<{ batch: ImportBatch }>("/api/imports", "POST", reviewed);
      onImported?.(batch);
      const skipped = batch.duplicateCount ? ` (skipped ${batch.duplicateCount} already there)` : "";
      undoSnackbar.current = snackbar.show({
        message: `Imported ${plural(batch.importedCount, "transaction")} into ${account?.name}${skipped}`,
        action: { label: "Undo", onClick: () => undo(batch) },
        timeout: 10000,
      });
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message);
      setCommitting(false);
    }
  }

  const reviewing = step === "review" && preview !== null;

  return (
    <Dialog
      open={open}
      // Stay open while saving, so the result is never lost.
      onOpenChange={(next) => (next || !committing) && onOpenChange(next)}
    >
      <DialogPopup
        style={{
          width: reviewing ? "min(960px, calc(100vw - 32px))" : "min(560px, calc(100vw - 32px))",
          maxWidth: "none",
        }}
      >
        <DialogTitle>{reviewing ? `Review ${preview.fileName}` : "Import transactions"}</DialogTitle>

        {reviewing ? (
          <Review
            preview={preview}
            account={account}
            filter={filter}
            onFilterChange={setFilter}
          />
        ) : (
          <>
            {accounts === null && !error ? (
              <Progress value={null} aria-label="Loading accounts" />
            ) : accounts?.length === 0 ? (
              <Button
                fillType="outlined"
                color="container"
                startIcon="add"
                onClick={() => setNewAccountOpen(true)}
              >
                Create an account to import into
              </Button>
            ) : (
              <div style={{ display: "flex", gap: "var(--avl-spacing-x2)", alignItems: "center" }}>
                <Select
                  label="Account"
                  placeholder="Choose an account"
                  className="import-account-select"
                  items={(accounts ?? []).map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` }))}
                  value={accountId}
                  onValueChange={(id) => chooseAccount(accounts?.find((a) => a.id === id) ?? null)}
                  disabled={!accounts?.length}
                >
                  {(accounts ?? []).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </SelectItem>
                  ))}
                </Select>
                <Tooltip label="New account">
                  <IconButton
                    icon="add"
                    aria-label="New account"
                    fillType="outlined"
                    color="container"
                    onClick={() => setNewAccountOpen(true)}
                  />
                </Tooltip>
              </div>
            )}

            <FileInput
              value={picked}
              onValueChange={chooseFile}
              disabled={parsing}
            />
            {parsing ? (
              <Progress value={null} aria-label={`Reading ${file?.name ?? "the file"}`} />
            ) : (
              file &&
              account && (
                <Button
                  startIcon="table_view"
                  onClick={() => runPreview(account, file)}
                  style={{ alignSelf: "flex-start" }}
                >
                  Review
                </Button>
              )
            )}
          </>
        )}

        {error && (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        )}

        <DialogActions>
          {reviewing && (
            <Button
              fillType="text"
              startIcon="arrow_back"
              disabled={committing}
              onClick={() => {
                setStep("upload");
                setError("");
              }}
              style={{ marginInlineEnd: "auto" }}
            >
              Back
            </Button>
          )}
          <DialogClose render={<Button fillType="text" disabled={committing} />}>Cancel</DialogClose>
          {reviewing && (
            <Button
              startIcon="download_done"
              loading={committing}
              disabled={preview.errorCount > 0 || preview.newCount === 0}
              onClick={commit}
            >
              Import {plural(preview.newCount, "transaction")}
            </Button>
          )}
        </DialogActions>

        {/* Nested inside the popup so it stacks on top of it */}
        <AccountFormDialog
          account={null}
          open={newAccountOpen}
          onClose={() => setNewAccountOpen(false)}
          defaultCurrency={account?.currency ?? accounts?.[0]?.currency}
          onSaved={(created) => {
            setAccounts((list) =>
              [...(list ?? []), created].sort((a, b) => a.name.localeCompare(b.name)),
            );
            chooseAccount(created);
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

/** The review step: what will happen, a filter, and the table of parsed rows. */
function Review({
  preview,
  account,
  filter,
  onFilterChange,
}: {
  preview: ImportPreview;
  account: Account | null;
  filter: Filter;
  onFilterChange: (filter: Filter) => void;
}) {
  const counts: Record<Filter, number> = {
    all: preview.rowCount,
    new: preview.newCount,
    duplicate: preview.duplicateCount,
    error: preview.errorCount,
  };
  const filters = (["all", "new", "duplicate", "error"] as const).filter(
    (f) => f === "all" || counts[f] > 0,
  );
  const rows = filter === "all" ? preview.rows : preview.rows.filter((row) => row.status === filter);
  const shown = rows.slice(0, MAX_SHOWN_ROWS);
  const accountName = account?.name ?? "the account";
  const period =
    preview.periodStart && preview.periodEnd
      ? `, ${[...new Set([preview.periodStart, preview.periodEnd])].map((d) => formatDate(d)).join(" – ")}`
      : "";

  let notice: { color: "error" | "warning"; text: string } | null = null;
  if (preview.errorCount > 0) {
    notice = {
      color: "error",
      text:
        `${plural(preview.errorCount, "row")} can't be read, so this file can't be imported yet. ` +
        "Fix the file or this account's import script, then import it again.",
    };
  } else if (preview.newCount === 0) {
    notice = {
      color: "warning",
      text: preview.alreadyImported
        ? `You already imported this file on ${new Date(preview.alreadyImported.createdAt).toLocaleDateString()}. There's nothing new in it.`
        : `Every transaction in this file is already in ${accountName}. There's nothing new to import.`,
    };
  } else if (preview.alreadyImported) {
    notice = {
      color: "warning",
      text: `You imported this file before, on ${new Date(preview.alreadyImported.createdAt).toLocaleDateString()}. Only rows not already in ${accountName} will be added.`,
    };
  }

  return (
    <>
      {notice && (
        <Card color={notice.color} role={notice.color === "error" ? "alert" : "status"}>
          <CardContent>{notice.text}</CardContent>
        </Card>
      )}

      {/* With one kind of row, "All" and that kind would be the same list */}
      {filters.length > 2 ? (
        <ToggleGroup
          aria-label="Show rows"
          size="small"
          fillType="outlined"
          value={filter}
          onValueChange={onFilterChange}
          style={{ alignSelf: "flex-start", flexWrap: "wrap" }}
        >
          {filters.map((f) => (
            <ToggleGroupItem key={f} value={f}>
              {f === "all" ? "All" : STATUS[f].label} ({counts[f].toLocaleString()})
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : null}

      <div className="table-scroll">
        <Table className="data-table">
          <TableCaption>
            {shown.length < rows.length
              ? `Showing the first ${shown.length.toLocaleString()} of ${plural(rows.length, "row")}`
              : plural(rows.length, "row")}
          </TableCaption>
          <TableHead>
            <TableRow>
              <TableHeaderCell>#</TableHeaderCell>
              <TableHeaderCell>Date</TableHeaderCell>
              <TableHeaderCell>Description</TableHeaderCell>
              <TableHeaderCell style={{ textAlign: "end" }}>Amount</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.map((row) => (
              <PreviewTableRow key={row.number} row={row} />
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function PreviewTableRow({ row }: { row: PreviewRow }) {
  const status = STATUS[row.status];
  const statusCell = (
    <TableCell>
      <span className="status-pill" data-status={row.status}>
        <Icon name={status.icon} />
        {status.label}
      </span>
      {row.status === "error" && <div className="import-row-error">{row.error}</div>}
    </TableCell>
  );

  if (row.status === "error") {
    // Show the values as they are, so the problem is easy to find and fix.
    return (
      <TableRow data-status="error">
        <TableCell className="cell-number">{row.number}</TableCell>
        <TableCell className="cell-nowrap">{row.date}</TableCell>
        <TableCell className="cell-description">{row.description}</TableCell>
        <TableCell className="cell-amount">{row.amount}</TableCell>
        {statusCell}
      </TableRow>
    );
  }
  return (
    <TableRow data-status={row.status}>
      <TableCell className="cell-number">{row.number}</TableCell>
      <TableCell className="cell-nowrap">{formatDate(row.date)}</TableCell>
      <TableCell className="cell-description">{row.description}</TableCell>
      <TableCell className="cell-amount" data-income={row.amount > 0 || undefined}>
        {formatAmount(row.amount, row.currency)}
      </TableCell>
      {statusCell}
    </TableRow>
  );
}
