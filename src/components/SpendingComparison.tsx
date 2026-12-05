import Link from "next/link";
import {
  Accordion,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
  InputChip,
  Typography,
  type MaterialSymbol,
} from "anvilui";
import { currentMonth, formatDateRangeParam, monthRange, previousMonth } from "@/lib/date-range";
import { formatMonth, formatPercent } from "@/lib/format";
import { formatAmount } from "@/lib/money";
import type { TagSpending } from "@/lib/spending";
import { sumAmounts } from "@/lib/spending-tree";

/** Opens the transactions page with a month's transactions. */
const monthLink = (month: string) => ({
  pathname: "/transactions",
  query: { dates: formatDateRangeParam(monthRange(month)) },
});

/**
 * A collapsible card with what was spent in one month in one currency, in large text, and
 * how much more or less that is than the month before.
 */
export function SpendingComparison({
  spending,
  month,
  currency,
}: {
  /** Can include other months and currencies. Each transaction must be counted once. */
  spending: TagSpending[];
  /** "YYYY-MM" */
  month: string;
  currency: string;
}) {
  const before = previousMonth(month);
  const total = (m: string) =>
    sumAmounts(spending.filter((s) => s.month === m && s.currency === currency));
  const current = total(month);
  const previous = total(before);
  const difference = current - previous;
  const direction =
    previous === 0 || difference === 0 ? undefined : difference > 0 ? "more" : "less";
  // The month isn't over yet, so it's likely to grow
  const inProgress = month === currentMonth();

  let change: string;
  let changeIcon: MaterialSymbol | undefined;
  if (previous === 0) {
    change = `Nothing spent in ${formatMonth(before)}`;
  } else if (difference === 0) {
    change = `The same as ${formatMonth(before)}`;
    changeIcon = "trending_flat";
  } else {
    const amount = formatAmount(Math.abs(difference), currency);
    const percent = formatPercent(Math.abs(difference) / previous);
    change = `${amount} (${percent}) ${direction} than ${formatMonth(before)}`;
    changeIcon = direction === "more" ? "trending_up" : "trending_down";
  }

  return (
    <Accordion defaultValue={["month-total"]}>
      <AccordionItem value="month-total" className="collapsible-card">
        <AccordionTrigger as="h2">
          <Typography type="h6" as="span">
            Spent this month
            {inProgress && " so far"}
          </Typography>
        </AccordionTrigger>
        <AccordionPanel>
          <div className="month-hero">
            <Link className="month-hero-amount" href={monthLink(month)}>
              {formatAmount(current, currency)}
            </Link>
            <div className="month-hero-footer">
              <InputChip
                className="comparison-change"
                data-change={direction}
                startIcon={changeIcon}
              >
                {change}
              </InputChip>
              <Link className="month-hero-previous" href={monthLink(before)}>
                {formatMonth(before)}: {formatAmount(previous, currency)}
              </Link>
            </div>
          </div>
        </AccordionPanel>
      </AccordionItem>
    </Accordion>
  );
}
