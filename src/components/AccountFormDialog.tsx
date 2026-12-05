import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardContent,
  Combobox,
  ComboboxItem,
  Dialog,
  DialogActions,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  Input,
  useSnackbar,
} from "anvilui";
import { api } from "@/lib/client";
import { formatCurrency } from "@/lib/format";
import type { Account } from "@/lib/accounts";
import { ACCOUNT_NAME_MAX_LENGTH, CURRENCY_CODES } from "@/lib/validation";

/** Create an account (account = null) or edit one: name and fallback currency. */
export function AccountFormDialog({
  open,
  onClose,
  account,
  defaultCurrency,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  account: Account | null;
  /** Prefills a new account's currency, e.g. from the user's other accounts. */
  defaultCurrency?: string;
  onSaved: (account: Account) => void;
}) {
  const snackbar = useSnackbar();
  const [currency, setCurrency] = useState<string | null>(null);
  const [currencyText, setCurrencyText] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Bumped on open so the uncontrolled fields reset.
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    const initial = account?.currency ?? defaultCurrency;
    setCurrency(initial ?? null);
    setCurrencyText(initial ? formatCurrency(initial) : "");
    setError("");
    setLoading(false);
    setFormKey((k) => k + 1);
  }, [open]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setLoading(true);
    try {
      const body = { name: data.name, currency };
      const { account: saved } = account
        ? await api<{ account: Account }>(`/api/accounts/${account.id}`, "PATCH", body)
        : await api<{ account: Account }>("/api/accounts", "POST", body);
      onSaved(saved);
      snackbar.show({ message: account ? `Saved ${saved.name}` : `Created ${saved.name}` });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup>
        <form key={formKey} onSubmit={onSubmit} className="form">
          <DialogTitle>{account ? `Edit ${account.name}` : "New account"}</DialogTitle>
          <DialogDescription>
            A bank account, card or wallet that you import transactions into.
            {!account &&
              " Once it's created, edit its import script on the Accounts page to fit its files."}
          </DialogDescription>
          <Field name="name">
            <Input
              label="Name"
              required
              maxLength={ACCOUNT_NAME_MAX_LENGTH}
              defaultValue={account?.name}
              autoFocus
            />
            <FieldError />
          </Field>
          <Field name="currency">
            {/* Filters on the whole label, so both "eur" and "swiss" find a match */}
            <Combobox
              label="Currency"
              placeholder="Search by code or name"
              required
              autoHighlight
              items={CURRENCY_CODES}
              itemToStringLabel={formatCurrency}
              value={currency}
              onValueChange={setCurrency}
              inputValue={currencyText}
              onInputValueChange={(text, details) => {
                // Typing drops the picked currency. Otherwise, typing "usd" over
                // a prefilled CHF without picking an option would save CHF.
                if (details.reason === "input-change") setCurrency(null);
                // Dropping it makes Base UI reset the text; keep what was typed.
                else if (details.reason === "none" && text === "") return details.cancel();
                setCurrencyText(text);
              }}
              empty="No currency found"
            >
              {(code: string) => (
                <ComboboxItem key={code} value={code}>
                  {formatCurrency(code)}
                </ComboboxItem>
              )}
            </Combobox>
            <FieldDescription>
              Account currency is only used for transactions that don&apos;t have a currency when imported.
              {account && " Changing it doesn't affect transactions you've already imported."}
            </FieldDescription>
            <FieldError match="valueMissing">Choose a currency from the list.</FieldError>
          </Field>
          {error && (
            <Card color="error" role="alert">
              <CardContent>{error}</CardContent>
            </Card>
          )}
          <DialogActions>
            <DialogClose render={<Button fillType="text" />}>Cancel</DialogClose>
            <Button type="submit" loading={loading}>
              {account ? "Save" : "Create"}
            </Button>
          </DialogActions>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
