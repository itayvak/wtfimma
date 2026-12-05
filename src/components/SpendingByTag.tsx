import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Accordion,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
  List,
  ListItem,
  Switch,
  Typography,
  useAnvil,
} from "anvilui";
import { formatDateRangeParam, monthRange } from "@/lib/date-range";
import { formatPercent } from "@/lib/format";
import { formatAmount } from "@/lib/money";
import type { Spending } from "@/lib/spending";
import {
  buildSpendingTree,
  flattenSpendingTree,
  sumAmounts,
  type SpendingNode,
} from "@/lib/spending-tree";
import type { Tag } from "@/lib/tags";
import {
  OTHER_CHART_COLOR,
  subTagChartColor,
  tagChartColor,
  UNTAGGED_CHART_COLOR,
} from "@/theme/chart-colors";
import type { PieSlice } from "./SpendingPie";
import { tagIndent } from "./TagTreeLabel";

const SpendingPie = dynamic(() => import("./SpendingPie").then((module) => module.SpendingPie), {
  ssr: false,
});

/** With more top-level tags than this, the smallest ones are combined into "Other tags". */
const MAX_TAG_SLICES = 6;
/** Like MAX_TAG_SLICES, for each tag's sub-tags. */
const MAX_SUB_TAG_SLICES = 6;
/** Sub-tags with less than this share of all spending are combined, as they'd be too thin. */
const MIN_SUB_TAG_SHARE = 0.02;

type Slice = PieSlice & {
  id: string;
  /** The tags in this slice. Only "Other" slices have several, and "Untagged" has none. */
  nodes: SpendingNode[];
  subSlices: Slice[];
};

/**
 * Divides nodes, which must have the largest first, into those that get a
 * slice and those that are combined into an "Other" slice. Combines the ones
 * below minAmount, and makes sure there are at most maxSlices with "Other".
 */
function combineSmallest(
  nodes: SpendingNode[],
  maxSlices: number,
  minAmount = 0,
): [shown: SpendingNode[], combined: SpendingNode[]] {
  const large = nodes.filter((node) => node.amount >= minAmount).length;
  if (large === nodes.length && large <= maxSlices) return [nodes, []];
  const count = Math.min(large, maxSlices - 1);
  // "Other" takes a slice too, so it's never just one tag
  if (nodes.length - count === 1) return [nodes, []];
  return [nodes.slice(0, count), nodes.slice(count)];
}

function getFill({ color, shade }: SpendingNode, mode: "light" | "dark"): string {
  return shade === null ? tagChartColor(color, mode) : subTagChartColor(color, shade, mode);
}

/** A tag's largest sub-tags first, then "Other in …". */
function toSubSlices(parent: SpendingNode, total: number, mode: "light" | "dark"): Slice[] {
  const [shown, combined] = combineSmallest(
    parent.children,
    MAX_SUB_TAG_SLICES,
    total * MIN_SUB_TAG_SHARE,
  );
  // A single "Other" slice wouldn't say more than the parent's slice
  if (shown.length === 0) return [];
  const slices = shown.map((node): Slice => ({
    id: node.id,
    name: node.name,
    amount: node.amount,
    fill: getFill(node, mode),
    nodes: [node],
    subSlices: [],
  }));
  if (combined.length > 0) {
    slices.push({
      id: `${parent.id}-other`,
      name: `Other in ${parent.name}`,
      amount: sumAmounts(combined),
      fill: OTHER_CHART_COLOR,
      nodes: combined,
      subSlices: [],
    });
  }
  return slices;
}

/** The largest top-level tags first, then "Other tags" and "Untagged". */
function toSlices(tree: SpendingNode[], untagged: number, mode: "light" | "dark"): Slice[] {
  const total = sumAmounts(tree) + untagged;
  const [shown, combined] = combineSmallest(tree, MAX_TAG_SLICES);
  const slices = shown.map((node): Slice => ({
    id: node.id,
    name: node.name,
    amount: node.amount,
    fill: getFill(node, mode),
    nodes: [node],
    subSlices: toSubSlices(node, total, mode),
  }));
  if (combined.length > 0) {
    slices.push({
      id: "other",
      name: "Other tags",
      amount: sumAmounts(combined),
      fill: OTHER_CHART_COLOR,
      nodes: combined,
      subSlices: [],
    });
  }
  if (untagged > 0) {
    slices.push({
      id: "untagged",
      name: "Untagged",
      amount: untagged,
      fill: UNTAGGED_CHART_COLOR,
      nodes: [],
      subSlices: [],
    });
  }
  return slices;
}

/** The color of the slice that each tag is in, by node id. */
function getNodeFills(slices: Slice[]): Map<string, string> {
  const fills = new Map<string, string>();
  for (const { fill, nodes, subSlices } of slices) {
    for (const node of nodes) {
      fills.set(node.id, fill);
      // Unless they're in a sub-slice, they're part of this slice
      for (const child of node.children) fills.set(child.id, fill);
    }
    for (const sub of subSlices) for (const node of sub.nodes) fills.set(node.id, sub.fill);
  }
  return fills;
}

/**
 * A collapsible pie chart and list of one month's spending by tag, in one currency. With
 * sub-tags split, the chart has a second ring and the list shows the tag tree.
 */
export function SpendingByTag({
  spending,
  tags,
  month,
  currency,
}: {
  /** Can include other months and currencies, which aren't shown. */
  spending: Spending;
  /** All of the user's tags. */
  tags: Tag[];
  /** "YYYY-MM" */
  month: string;
  currency: string;
}) {
  const { colorMode } = useAnvil();
  const [splitSubTags, setSplitSubTags] = useState(false);
  const shown = (splitSubTags ? spending.separate : spending.topLevel).filter(
    (s) => s.month === month && s.currency === currency,
  );
  // Without splitting, there are only top-level tags
  const tree = buildSpendingTree(shown, splitSubTags ? tags : []);
  const untagged = sumAmounts(shown.filter((s) => s.tag === null));
  const slices = toSlices(tree, untagged, colorMode);
  const nodeFills = getNodeFills(slices);
  const total = sumAmounts(slices);

  /** Makes a list item a link to the tag's transactions in this month. */
  const tagLink = (tagId: number) => (
    <Link
      href={{
        pathname: "/transactions",
        query: { tagId, dates: formatDateRangeParam(monthRange(month)) },
      }}
    />
  );
  const renderPercent = (amount: number) => (
    <span className="spending-percent">{formatPercent(amount / total)}</span>
  );
  const renderAmount = (amount: number) => (
    <span className="spending-amount">{formatAmount(amount, currency)}</span>
  );

  return (
    <Accordion defaultValue={["spending-by-tag"]}>
      <AccordionItem value="spending-by-tag" className="collapsible-card">
        <AccordionTrigger as="h2">
          <Typography type="h6" as="span">
            Spending by tag
          </Typography>
        </AccordionTrigger>
        <AccordionPanel>
          {/* Not in the title, as that's a button */}
          <label className="switch-label spending-switch">
            <Switch checked={splitSubTags} onCheckedChange={setSplitSubTags} />
            Split sub-tags
          </label>
          <div className="spending-breakdown">
            <div className="spending-pie">
              <SpendingPie slices={slices} currency={currency} />
            </div>
            <List divided className="spending-list">
              {splitSubTags &&
                flattenSpendingTree(tree).map(({ node, depth }) => (
                  <ListItem
                    key={node.id}
                    // Not in the label, so that the percentages aren't indented
                    start={renderPercent(node.amount)}
                    label={
                      <div style={tagIndent(depth)}>
                        <div
                          className="spending-tree-label"
                          data-total={node.children.length > 0 || undefined}
                        >
                          <span
                            className="chart-swatch"
                            style={{ backgroundColor: nodeFills.get(node.id) }}
                          />
                          <span>
                            {node.name}
                            {node.parentName && (
                              <span className="visually-hidden">, sub-tag of {node.parentName}</span>
                            )}
                          </span>
                        </div>
                      </div>
                    }
                    end={renderAmount(node.amount)}
                    render={tagLink(node.tagId)}
                  />
                ))}
              {slices
                // The tree already has all of the tags, including the ones in "Other"
                .filter(({ id }) => !splitSubTags || id === "untagged")
                .map(({ id, name, amount, fill, nodes }) => (
                  <ListItem
                    key={id}
                    start={
                      <div className="spending-start">
                        {renderPercent(amount)}
                        <span className="chart-swatch" style={{ backgroundColor: fill }} />
                      </div>
                    }
                    label={name}
                    description={
                      id === "other"
                        ? nodes
                            .map((node) => `${node.name} ${formatAmount(node.amount, currency)}`)
                            .join(" · ")
                        : undefined
                    }
                    end={renderAmount(amount)}
                    // "Other tags" and "Untagged" aren't a single tag to filter by
                    render={nodes.length === 1 ? tagLink(nodes[0].tagId) : undefined}
                  />
                ))}
            </List>
          </div>
        </AccordionPanel>
      </AccordionItem>
    </Accordion>
  );
}
