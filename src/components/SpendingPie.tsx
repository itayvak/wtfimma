import { Pie, PieChart, Sector, Tooltip } from "recharts";
import type { PieLabelRenderProps, PieSectorShapeProps } from "recharts";
import { formatPercent } from "@/lib/format";
import { formatAmount } from "@/lib/money";

/** Smaller slices don't have room for a label. */
const MIN_LABEL_SHARE = 0.04;

// Percentages of the largest radius that fits. The rings have a small gap
// between them, and there's room for labels around the chart.
const INNER_RING_END = "44%";
const OUTER_RING_START = "45%";
const CHART_EDGE = "72%";

export type PieSlice = {
  name: string;
  amount: number;
  fill: string;
  /** Shown around the slice. Either empty, or adds up to exactly its amount. */
  subSlices: PieSlice[];
};

type RingSlice = {
  name: string;
  amount: number;
  fill: string;
  /**
   * - inner: has sub-slices around it
   * - edge: reaches the chart's edge, so it has room for a label and to grow
   * - empty: not drawn. Keeps the outer ring lined up with the inner one,
   *   where a slice without sub-slices fills both.
   */
  kind: "inner" | "edge" | "empty";
};

/**
 * A pie chart of amounts, clockwise from the top. If any slices have
 * sub-slices, those are in a second ring around it. Hidden from screen readers
 * and the keyboard, so show the same numbers as text next to it.
 *
 * Load this with next/dynamic, as Recharts is large.
 */
export function SpendingPie({ slices, currency }: { slices: PieSlice[]; currency: string }) {
  const total = slices.reduce((sum, slice) => sum + slice.amount, 0);
  const innerRing = slices.map(
    ({ name, amount, fill, subSlices }): RingSlice => ({
      name,
      amount,
      fill,
      kind: subSlices.length > 0 ? "inner" : "edge",
    }),
  );
  const outerRing = slices.flatMap(({ name, amount, fill, subSlices }): RingSlice[] =>
    subSlices.length > 0
      ? subSlices.map((sub) => ({
          name: sub.name,
          amount: sub.amount,
          fill: sub.fill,
          kind: "edge",
        }))
      : [{ name, amount, fill, kind: "empty" }],
  );
  const hasOuterRing = innerRing.some((slice) => slice.kind === "inner");

  return (
    <div aria-hidden>
      <PieChart responsive accessibilityLayer={false} style={{ width: "100%", aspectRatio: 1 }}>
        <Pie
          {...RING_PROPS}
          data={innerRing}
          outerRadius={(slice: RingSlice) => (slice.kind === "inner" ? INNER_RING_END : CHART_EDGE)}
          stroke={gapColor(innerRing)}
        />
        {hasOuterRing && (
          <Pie
            {...RING_PROPS}
            data={outerRing}
            innerRadius={OUTER_RING_START}
            outerRadius={CHART_EDGE}
            stroke={gapColor(outerRing)}
          />
        )}
        <Tooltip
          animationDuration={150}
          content={({ active, payload }) => {
            const slice = payload?.[0];
            if (!active || !slice) return null;
            const amount = Number(slice.value);
            return (
              <div className="chart-tooltip">
                <strong>{formatAmount(amount, currency)}</strong>
                <div>
                  {slice.name} · {formatPercent(amount / total)}
                </div>
              </div>
            );
          }}
        />
      </PieChart>
    </div>
  );
}

/** Both rings need the same angles to line up. */
const RING_PROPS = {
  dataKey: "amount",
  nameKey: "name",
  startAngle: 90,
  endAngle: -270,
  cornerRadius: 6,
  strokeWidth: 2,
  shape: renderSlice,
  label: renderLabel,
  labelLine: false,
  rootTabIndex: -1,
  animationBegin: 0,
  animationDuration: 500,
};

/** The gap between slices. A single slice would get a line across it. */
const gapColor = (ring: RingSlice[]) =>
  ring.length > 1 ? "var(--avl-color-container)" : "none";

/** While hovered, slices at the edge grow a little. The others don't have room to, so they fade. */
function renderSlice({ isActive, ...props }: PieSectorShapeProps) {
  const { kind } = props.payload as RingSlice;
  if (kind === "empty") return null;
  return kind === "edge" ? (
    <Sector {...props} outerRadius={props.outerRadius + (isActive ? 4 : 0)} />
  ) : (
    <Sector {...props} fillOpacity={isActive ? 0.85 : 1} />
  );
}

/** The slice's percentage, just outside the chart. */
function renderLabel({
  cx,
  cy,
  midAngle = 0,
  outerRadius,
  percent = 0,
  payload,
}: PieLabelRenderProps) {
  if ((payload as RingSlice).kind !== "edge" || percent < MIN_LABEL_SHARE) return null;
  const angle = (-midAngle * Math.PI) / 180;
  const radius = outerRadius + 20;
  return (
    <text
      x={cx + radius * Math.cos(angle)}
      y={cy + radius * Math.sin(angle)}
      textAnchor="middle"
      dominantBaseline="central"
      className="chart-label"
    >
      {formatPercent(percent)}
    </text>
  );
}
