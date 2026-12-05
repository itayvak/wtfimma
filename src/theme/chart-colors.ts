import { createTheme, type ThemePair } from "anvilui";
import { withShade } from "@/lib/tag-colors";

const themes = new Map<string, ThemePair>();

/**
 * A top-level tag's color for charts. Tag colors can be too pale or too dark to see on a
 * card, so this is the primary color of a Material theme made from it: the
 * same hue, with enough contrast in the given color mode.
 */
export function tagChartColor(color: string, mode: "light" | "dark"): string {
  let theme = themes.get(color);
  if (!theme) {
    theme = createTheme(color);
    themes.set(color, theme);
  }
  return theme[mode].primary;
}

// For slices that aren't a tag. Neutral, and different from each other.
export const UNTAGGED_CHART_COLOR = "var(--avl-color-on-background-muted)";
export const OTHER_CHART_COLOR =
  "color-mix(in srgb, var(--avl-color-on-background-muted) 65%, var(--avl-color-container))";

/**
 * The OKLab lightness of each sub-tag shade. They're spread around the
 * lightness of tagChartColor, which is about 0.49 in light mode and 0.835 in
 * dark mode. Any closer together and they'd be hard to tell apart; any closer
 * to the card's color and they'd be hard to see.
 */
const SHADE_LIGHTNESS = {
  light: [0.55, 0.61, 0.66, 0.72, 0.43, 0.37],
  dark: [0.78, 0.72, 0.66, 0.6, 0.54, 0.48],
};

/** A sub-tag's color for charts: a shade of its parent's. shade is below SUB_TAG_SHADES. */
export function subTagChartColor(
  parentColor: string,
  shade: number,
  mode: "light" | "dark",
): string {
  return withShade(tagChartColor(parentColor, mode), shade, SHADE_LIGHTNESS[mode][shade]);
}
