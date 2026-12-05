import { useEffect, useState } from "react";
import Head from "next/head";
import { Card, CardContent, Progress, Select, SelectItem, Typography } from "anvilui";
import { SpendingByTag } from "@/components/SpendingByTag";
import { SpendingComparison } from "@/components/SpendingComparison";
import { api } from "@/lib/client";
import { formatMonth } from "@/lib/format";
import { requireUser } from "@/lib/session";
import type { Spending, TagSpending } from "@/lib/spending";
import type { Tag } from "@/lib/tags";

export const getServerSideProps = requireUser;

/** Each currency's months with spending, newest first. The currency used in the most months is first. */
function monthsByCurrency(spending: TagSpending[]): [currency: string, months: string[]][] {
  const months = new Map<string, Set<string>>();
  for (const { currency, month } of spending) {
    months.set(currency, (months.get(currency) ?? new Set()).add(month));
  }
  return [...months]
    .map(([currency, set]): [string, string[]] => [currency, [...set].sort().reverse()])
    .sort(([a, aMonths], [b, bMonths]) => bMonths.length - aMonths.length || a.localeCompare(b));
}

/** One month's spending by tag. Currencies can't be added together, so it shows one at a time. */
export default function Home() {
  const [spending, setSpending] = useState<Spending | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [error, setError] = useState("");
  // What the user picked, if anything. It may not have any spending.
  const [pickedCurrency, setPickedCurrency] = useState<string | null>(null);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api<Spending>("/api/spending"), api<{ tags: Tag[] }>("/api/tags")])
      .then(([spending, { tags }]) => {
        setSpending(spending);
        setTags(tags);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  // Both ways of counting have the same months and currencies
  const currencies = monthsByCurrency(spending?.topLevel ?? []);
  const [currency, months] =
    currencies.find(([code]) => code === pickedCurrency) ?? currencies[0] ?? ["", []];
  const month = months.find((m) => m === pickedMonth) ?? months[0];

  const monthItems = months.map((value) => ({ value, label: formatMonth(value) }));
  const currencyItems = currencies.map(([value]) => ({ value, label: value }));

  return (
    <>
      <Head>
        <title>wtfimma</title>
      </Head>
      <div className="list-page">
        <div className="page-header">
          <Typography type="h4" as="h1">
            Home
          </Typography>
          {month && (
            <div className="page-filters">
              <Select
                label="Month"
                items={monthItems}
                value={month}
                onValueChange={(value) => value && setPickedMonth(value)}
              >
                {monthItems.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </Select>
              {currencies.length > 1 && (
                <Select
                  label="Currency"
                  items={currencyItems}
                  value={currency}
                  onValueChange={(value) => value && setPickedCurrency(value)}
                >
                  {currencyItems.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </Select>
              )}
            </div>
          )}
        </div>

        {error ? (
          <Card color="error" role="alert">
            <CardContent>{error}</CardContent>
          </Card>
        ) : !spending ? (
          <Progress value={null} aria-label="Loading spending" />
        ) : !month ? (
          <Card>
            <CardContent>
              You don&apos;t have any spending yet. Import some transactions on the Transactions
              page to see where your money goes.
            </CardContent>
          </Card>
        ) : (
          <>
            <SpendingComparison spending={spending.topLevel} month={month} currency={currency} />
            <SpendingByTag spending={spending} tags={tags} month={month} currency={currency} />
          </>
        )}
      </div>
    </>
  );
}
