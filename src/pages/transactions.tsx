import { useEffect, useMemo, useRef, useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import {
  Button,
  Card,
  CardContent,
  DateInput,
  FAB,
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
  Tooltip,
  Typography,
  useSnackbar,
} from "anvilui";
import type { DateRange } from "anvilui";
import { AdjustAmountDialog } from "@/components/AdjustAmountDialog";
import { ImportDialog } from "@/components/ImportDialog";
import { TagFormDialog } from "@/components/TagFormDialog";
import { tagIndent } from "@/components/TagTreeLabel";
import { TransactionTags } from "@/components/TransactionTags";
import { api } from "@/lib/client";
import { formatDateRangeParam, lastMonth, parseDateRange } from "@/lib/date-range";
import { byName, formatDate, formatDateTime, plural } from "@/lib/format";
import { formatAmount } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { buildTagTree, withSubTags } from "@/lib/tag-tree";
import type { Account } from "@/lib/accounts";
import type { ImportBatch } from "@/lib/imports";
import type { Tag } from "@/lib/tags";
import type { Transaction, TransactionPage } from "@/lib/transactions";

export const getServerSideProps = requireUser;

const PAGE_SIZE = 100;
const ALL = "all";

/**
 * The user's transactions, newest first, optionally from one account, with
 * one tag (or its sub-tags) or between two dates. Other pages can link to a
 * tag with `?tagId=`, and to dates with `?dates=` (see lib/date-range). Shows
 * the last month by default.
 */
export default function Transactions() {
  // Everything is loaded again when this changes
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  const snackbar = useSnackbar();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [batches, setBatches] = useState<Map<number, ImportBatch>>(new Map());
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagsLoaded, setTagsLoaded] = useState(false);
  /** ALL or an account's id. */
  const [filter, setFilter] = useState(ALL);
  const router = useRouter();
  const { tagId } = router.query;
  /** ALL or a tag's id, which includes its sub-tags. Kept in the URL. */
  const tagFilter = typeof tagId === "string" && /^[1-9]\d*$/.test(tagId) ? tagId : ALL;
  /** As in the URL. A string, so effects only run again when it changes. */
  const datesParam = typeof router.query.dates === "string" ? router.query.dates : undefined;
  /** Both days included, or null for all dates. Undefined until it's in the URL. */
  const dates = useMemo(() => parseDateRange(datesParam), [datesParam]);
  const [data, setData] = useState<TransactionPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  /** The transaction that a new tag is being created for. */
  const [newTagFor, setNewTagFor] = useState<number | null>(null);
  // Separate from its transaction, so its text doesn't change while it closes.
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [toAdjust, setToAdjust] = useState<Transaction | null>(null);
  // Tag changes are saved one at a time, so quick clicks can't be saved out of order.
  const tagSaves = useRef<Promise<void>>(Promise.resolve());
  // Only the latest request may update the table.
  const latestRequest = useRef(0);

  async function load(offset: number) {
    const request = ++latestRequest.current;
    setLoading(true);
    setError("");
    try {
      // So the results include the latest tag changes
      await tagSaves.current;
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
      if (filter !== ALL) params.set("accountId", filter);
      if (tagFilter !== ALL) params.set("tagId", tagFilter);
      if (dates) {
        params.set("from", dates.start);
        params.set("to", dates.end);
      }
      const page = await api<TransactionPage>(`/api/transactions?${params}`);
      if (request !== latestRequest.current) return;
      setData((current) =>
        offset > 0 && current
          ? { ...page, transactions: [...current.transactions, ...page.transactions] }
          : page,
      );
    } catch (err) {
      if (request === latestRequest.current) setError((err as Error).message);
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }

  function showTag(transactionId: number, tagId: number, assigned: boolean) {
    setData(
      (current) =>
        current && {
          ...current,
          transactions: current.transactions.map((t) => {
            if (t.id !== transactionId) return t;
            const others = t.tagIds.filter((id) => id !== tagId);
            return { ...t, tagIds: assigned ? [...others, tagId] : others };
          }),
        },
    );
  }

  /** Only updates the amount, as the saved transaction may not have the latest tag changes. */
  function showAdjustedAmount({ id, adjustedAmount }: Transaction) {
    setData(
      (current) =>
        current && {
          ...current,
          transactions: current.transactions.map((t) => (t.id === id ? { ...t, adjustedAmount } : t)),
        },
    );
  }

  /** Adds or removes a tag right away, and puts it back if that can't be saved. */
  function changeTag(transactionId: number, tagId: number, assigned: boolean) {
    showTag(transactionId, tagId, assigned);
    tagSaves.current = tagSaves.current.then(async () => {
      try {
        await api(`/api/transactions/${transactionId}/tags/${tagId}`, assigned ? "POST" : "DELETE");
      } catch (err) {
        showTag(transactionId, tagId, !assigned);
        // The transaction may already have been removed from a filtered table
        refresh();
        snackbar.show({ message: `Couldn't save the tag: ${(err as Error).message}`, closeButton: true });
      }
    });
  }

  /** Changes the filters kept in the URL. Undefined removes one. */
  function updateQuery(changes: { tagId?: string; dates?: string }) {
    const query = { ...router.query, ...changes };
    for (const key of Object.keys(query) as (keyof typeof query)[]) {
      if (query[key] === undefined) delete query[key];
    }
    // Shallow, as only the browser uses the filters
    router.replace({ pathname: "/transactions", query }, undefined, { shallow: true });
  }

  function filterByTag(value: string) {
    if (value === tagFilter) return;
    updateQuery({ tagId: value === ALL ? undefined : value });
  }

  function filterByDates(range: DateRange | null) {
    updateQuery({ dates: formatDateRangeParam(range) });
  }

  /**
   * Removes a transaction that lost the tag the table is filtered by. Done when
   * its checklist closes, as removing it earlier would close the checklist. The
   * total has to match what's shown for "Load more" to continue correctly.
   */
  function removeIfFilteredOut(transactionId: number) {
    if (tagFilter === ALL) return;
    const matching = withSubTags(tags, Number(tagFilter));
    setData((current) => {
      const transaction = current?.transactions.find((t) => t.id === transactionId);
      if (!current || !transaction || transaction.tagIds.some((id) => matching.has(id))) return current;
      return {
        transactions: current.transactions.filter((t) => t !== transaction),
        total: current.total - 1,
      };
    });
  }

  // Links can change the filters in the URL too, so this isn't in
  // filterByTag. It has to be before the effect that loads the new data.
  useEffect(() => {
    setData(null);
  }, [tagFilter, datesParam]);

  useEffect(() => {
    // Without dates (or with ones that can't be read), show the last month.
    // Done here, as the server's today may not be the browser's.
    if (router.isReady && dates === undefined) filterByDates(lastMonth());
  }, [router.isReady, dates]);

  useEffect(() => {
    // Loaded once the dates are in the URL
    if (dates !== undefined) load(0);
  }, [filter, tagFilter, datesParam, version]);

  useEffect(() => {
    // The tag may have been deleted
    if (tagsLoaded && !tags.some((t) => String(t.id) === tagFilter)) filterByTag(ALL);
  }, [tagsLoaded, tags, tagFilter]);

  useEffect(() => {
    api<{ accounts: Account[] }>("/api/accounts")
      .then(({ accounts }) => {
        setAccounts(accounts);
        // The account may have been deleted
        setFilter((id) => (accounts.some((a) => String(a.id) === id) ? id : ALL));
      })
      .catch((err: Error) => setError(err.message));
    api<{ imports: ImportBatch[] }>("/api/imports")
      .then(({ imports }) => setBatches(new Map(imports.map((b) => [b.id, b]))))
      .catch((err: Error) => setError(err.message));
    api<{ tags: Tag[] }>("/api/tags")
      .then(({ tags }) => {
        setTags(tags);
        setTagsLoaded(true);
      })
      .catch((err: Error) => setError(err.message));
  }, [version]);

  const filterItems = [
    { value: ALL, label: "All accounts" },
    ...accounts.map((a) => ({ value: String(a.id), label: a.name })),
  ];
  const tagTree = useMemo(() => buildTagTree(tags), [tags]);
  const tagFilterItems = [
    { value: ALL, label: "All tags", depth: 0 },
    ...tagTree.map(({ tag, depth }) => ({ value: String(tag.id), label: tag.name, depth })),
  ];
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const showAccount = filter === ALL;

  return (
    <>
      <Head>
        <title>Transactions · wtfimma</title>
      </Head>
      <div className="table-page transactions-page">
        <div className="page-header">
          <Typography type="h4" as="h1">
            Transactions
          </Typography>
          <div className="page-filters">
            <Select
              label="Account"
              items={filterItems}
              value={filter}
              onValueChange={(value) => {
                if (!value || value === filter) return;
                setData(null);
                setFilter(value);
              }}
            >
              {filterItems.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </Select>
            <Select
              label="Tag"
              items={tagFilterItems}
              // Empty until the tag's name has loaded, as it would show its id
              value={tagFilterItems.some((item) => item.value === tagFilter) ? tagFilter : null}
              onValueChange={(value) => value && filterByTag(value)}
            >
              {tagFilterItems.map(({ value, label, depth }) => (
                <SelectItem key={value} value={value}>
                  <span style={tagIndent(depth)}>{label}</span>
                </SelectItem>
              ))}
            </Select>
            <div className="date-filter">
              <DateInput
                range
                label="Dates"
                className="date-filter-input"
                value={dates ?? null}
                onValueChange={filterByDates}
              />
              {dates && (
                <Tooltip label="All dates">
                  <IconButton
                    icon="close"
                    aria-label="Clear dates"
                    fillType="text"
                    color="container"
                    onClick={() => filterByDates(null)}
                  />
                </Tooltip>
              )}
            </div>
          </div>
        </div>

        {error && (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        )}

        {!data ? (
          loading && <Progress value={null} aria-label="Loading transactions" />
        ) : data.total === 0 ? (
          <Card>
            <CardContent>
              {tagFilter !== ALL || dates
                ? "No transactions match these filters."
                : showAccount
                  ? "You don't have any transactions yet."
                  : "This account has no transactions yet."}
            </CardContent>
          </Card>
        ) : (
          <div className="table-scroll">
            <Table className="data-table">
              <TableCaption>
                {data.transactions.length < data.total
                  ? `Showing ${data.transactions.length.toLocaleString()} of ${plural(data.total, "transaction")}`
                  : plural(data.total, "transaction")}
              </TableCaption>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Date</TableHeaderCell>
                  <TableHeaderCell>Description</TableHeaderCell>
                  <TableHeaderCell>Tags</TableHeaderCell>
                  {showAccount && <TableHeaderCell>Account</TableHeaderCell>}
                  <TableHeaderCell style={{ textAlign: "end" }}>Amount</TableHeaderCell>
                  <TableHeaderCell>Import</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.transactions.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="cell-nowrap">{formatDate(t.date)}</TableCell>
                    <TableCell className="cell-description">{t.description}</TableCell>
                    <TableCell>
                      <TransactionTags
                        transaction={t}
                        tagTree={tagTree}
                        activeTagId={tagFilter === ALL ? null : Number(tagFilter)}
                        onFilter={(tagId) => filterByTag(tagId === null ? ALL : String(tagId))}
                        onChange={(tagId, assigned) => changeTag(t.id, tagId, assigned)}
                        onCreate={() => setNewTagFor(t.id)}
                        onClose={() => removeIfFilteredOut(t.id)}
                      />
                    </TableCell>
                    {showAccount && <TableCell>{accountNames.get(t.accountId)}</TableCell>}
                    <TableCell
                      className="cell-amount"
                      data-income={(t.adjustedAmount ?? t.amount) > 0 || undefined}
                    >
                      <div className="transaction-amount">
                        <div>
                          {formatAmount(t.adjustedAmount ?? t.amount, t.currency)}
                          {t.adjustedAmount !== null && (
                            <div className="import-hint">was {formatAmount(t.amount, t.currency)}</div>
                          )}
                        </div>
                        <Tooltip label="Change amount">
                          <IconButton
                            icon="price_change"
                            aria-label={`Change amount of ${t.description}`}
                            size="small"
                            fillType="text"
                            color="container"
                            // There's nothing to reduce
                            disabled={t.amount === 0}
                            onClick={() => {
                              setToAdjust(t);
                              setAdjustOpen(true);
                            }}
                          />
                        </Tooltip>
                      </div>
                    </TableCell>
                    <TableCell className="cell-description">
                      <BatchInfo batch={t.batchId === null ? undefined : batches.get(t.batchId)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.transactions.length < data.total && (
              <Button
                fillType="outlined"
                color="container"
                loading={loading}
                onClick={() => load(data.transactions.length)}
                style={{ marginTop: "var(--avl-spacing-x4)" }}
              >
                Load more
              </Button>
            )}
          </div>
        )}
      </div>

      <FAB icon="upload_file" label="Import" className="page-fab" onClick={() => setImportOpen(true)} />
      <ImportDialog
        open={importOpen}
        onOpenChange={(open) => {
          setImportOpen(open);
          // It can also create accounts
          if (!open) refresh();
        }}
        onImported={refresh}
      />
      <AdjustAmountDialog
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        transaction={toAdjust}
        onSaved={showAdjustedAmount}
      />
      <TagFormDialog
        open={newTagFor !== null}
        onClose={() => setNewTagFor(null)}
        tag={null}
        tags={tags}
        onSaved={(tag) => {
          setTags((list) => [...list, tag].sort(byName));
          if (newTagFor !== null) changeTag(newTagFor, tag.id, true);
        }}
      />
    </>
  );
}

/** The imported file's name, and when it was imported. */
function BatchInfo({ batch }: { batch: ImportBatch | undefined }) {
  if (!batch) return null;
  return (
    <>
      {batch.fileName}
      <div className="import-hint">{formatDateTime(batch.createdAt)}</div>
    </>
  );
}
