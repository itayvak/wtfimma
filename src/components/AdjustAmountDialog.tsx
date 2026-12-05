import { useEffect, useState } from "react";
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
  Input,
  useSnackbar,
} from "anvilui";
import { api } from "@/lib/client";
import { formatAmount, parseAmount, toDecimal } from "@/lib/money";
import type { Transaction } from "@/lib/transactions";

/**
 * Reduces a transaction's amount, such as when others paid the user back, or
 * goes back to the original. Amounts are entered without a sign.
 */
export function AdjustAmountDialog({
  open,
  onClose,
  transaction,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** Can only be null while closed. */
  transaction: Transaction | null;
  onSaved: (transaction: Transaction) => void;
}) {
  const snackbar = useSnackbar();
  // Changing either of these updates the other, as they add up to the original.
  const [paidBack, setPaidBack] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [error, setError] = useState("");
  /** Which button's request is being saved. */
  const [saving, setSaving] = useState<"save" | "restore" | null>(null);

  const currency = transaction?.currency ?? "USD";
  const original = Math.abs(transaction?.amount ?? 0);

  useEffect(() => {
    if (!open || !transaction) return;
    const current = Math.abs(transaction.adjustedAmount ?? transaction.amount);
    setPaidBack(current === original ? "" : toDecimal(original - current, currency));
    setNewAmount(toDecimal(current, currency));
    setError("");
    setSaving(null);
  }, [open]);

  /** The entered amount in minor units, or null unless it's from 0 to the original. */
  function parse(text: string): number | null {
    const amount = parseAmount(text, currency);
    return typeof amount === "number" && amount >= 0 && amount <= original ? amount : null;
  }

  /** What's left of the original after subtracting the entered amount, or "" if it's invalid. */
  function subtract(text: string): string {
    const amount = parse(text);
    return amount === null ? "" : toDecimal(original - amount, currency);
  }

  /** Saves the new amount, or goes back to the original one (null). */
  async function save(adjustedAmount: number | null) {
    if (!transaction) return;
    setError("");
    setSaving(adjustedAmount === null ? "restore" : "save");
    try {
      const { transaction: saved } = await api<{ transaction: Transaction }>(
        `/api/transactions/${transaction.id}`,
        "PATCH",
        { adjustedAmount },
      );
      onSaved(saved);
      snackbar.show({
        message:
          saved.adjustedAmount === null
            ? `Amount is the original ${formatAmount(saved.amount, currency)}`
            : `Amount changed to ${formatAmount(saved.adjustedAmount, currency)}`,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving(null);
    }
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!transaction) return;
    const amount = parse(newAmount);
    if (amount === null) {
      setError(
        `Enter plain numbers from ${toDecimal(0, currency)} to ${toDecimal(original, currency)}.`,
      );
      return;
    }
    save(transaction.amount < 0 ? -amount : amount);
  }

  return (
    <Dialog
      open={open}
      // Stays open while saving, so a failed save can't go unnoticed
      onOpenChange={(next) => !next && !saving && onClose()}
    >
      <DialogPopup>
        <form onSubmit={onSubmit} className="form">
          <DialogTitle>Change amount</DialogTitle>
          <DialogDescription>
            {transaction?.description}. The original amount is{" "}
            {formatAmount(transaction?.amount ?? 0, currency)}, and you can go back to it at any time.
          </DialogDescription>
          <Input
            label={`Paid back (${currency})`}
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={paidBack}
            onValueChange={(value) => {
              setPaidBack(value);
              // Nothing was paid back if it's empty
              setNewAmount(subtract(value.trim() || "0"));
            }}
          />
          <Input
            label={`New amount (${currency})`}
            inputMode="decimal"
            autoComplete="off"
            value={newAmount}
            onValueChange={(value) => {
              setNewAmount(value);
              setPaidBack(subtract(value));
            }}
          />
          {error && (
            <Card color="error" role="alert">
              <CardContent>{error}</CardContent>
            </Card>
          )}
          <DialogActions>
            {transaction !== null && transaction.adjustedAmount !== null && (
              <Button
                type="button"
                fillType="text"
                loading={saving === "restore"}
                disabled={saving !== null}
                onClick={() => save(null)}
              >
                Restore original
              </Button>
            )}
            <DialogClose render={<Button fillType="text" />}>Cancel</DialogClose>
            <Button type="submit" loading={saving === "save"} disabled={saving !== null}>
              Save
            </Button>
          </DialogActions>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
