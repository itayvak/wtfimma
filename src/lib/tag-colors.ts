// Tag colors are stored as "#rrggbb". Shared by server and browser.

/** The colors suggested in the tag form. Any other color can be picked too. */
export const TAG_COLORS = [
  { name: "Rose", value: "#f2a3b3" },
  { name: "Red", value: "#f3a5a0" },
  { name: "Coral", value: "#f6b394" },
  { name: "Orange", value: "#f7c283" },
  { name: "Yellow", value: "#f6e08a" },
  { name: "Lime", value: "#d9e58c" },
  { name: "Green", value: "#b2dd9b" },
  { name: "Mint", value: "#9fdcb5" },
  { name: "Teal", value: "#95d8cc" },
  { name: "Cyan", value: "#9adbe6" },
  { name: "Sky", value: "#a3d0f2" },
  { name: "Blue", value: "#a6bdf2" },
  { name: "Indigo", value: "#b3b0f0" },
  { name: "Lavender", value: "#c9b1f0" },
  { name: "Purple", value: "#dbaee8" },
  { name: "Pink", value: "#f0aedb" },
  { name: "Tan", value: "#d8bfa3" },
  { name: "Sage", value: "#bccba6" },
  { name: "Slate", value: "#b4c3d1" },
  { name: "Gray", value: "#cbcbcb" },
];

export function randomTagColor(): string {
  return TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)].value;
}

/** A color's red, green and blue as linear light, from 0 to 1. */
function toLinearRgb(color: string): number[] {
  return [1, 3, 5].map((start) => {
    const channel = parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
}

/** Black or white, whichever has more contrast (as defined by WCAG) with the background. */
export function textColorOn(background: string): string {
  const [r, g, b] = toLinearRgb(background);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  const contrastWithBlack = (luminance + 0.05) / 0.05;
  return contrastWithWhite > contrastWithBlack ? "#ffffff" : "#000000";
}

// OKLab is a color space where equal steps in lightness look equal. The
// numbers are from its definition: https://bottosson.github.io/posts/oklab/

/** Lightness from 0 to 1, then a and b, which are the hue and how colorful it is. */
function toOklab(color: string): [lightness: number, a: number, b: number] {
  const [r, g, b] = toLinearRgb(color);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinearRgb(lightness: number, a: number, b: number): number[] {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/**
 * A color with another OKLab lightness, from 0 to 1, and its hue shifted by
 * some degrees. Less colorful if screens can't show the result otherwise.
 */
function adjustColor(color: string, lightness: number, hueShift: number): string {
  const [, oldA, oldB] = toOklab(color);
  const angle = (hueShift * Math.PI) / 180;
  const a = oldA * Math.cos(angle) - oldB * Math.sin(angle);
  const b = oldA * Math.sin(angle) + oldB * Math.cos(angle);
  let rgb: number[];
  let colorfulness = 1;
  do {
    rgb = oklabToLinearRgb(lightness, a * colorfulness, b * colorfulness);
    colorfulness -= 0.05;
  } while (colorfulness >= 0 && rgb.some((channel) => channel < 0 || channel > 1));
  const hex = rgb.map((channel) => {
    const linear = Math.min(Math.max(channel, 0), 1);
    const encoded = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${hex.join("")}`;
}

/**
 * How far each shade's hue is from the parent's, in degrees. They're small, as
 * with larger ones, sub-tags don't look related to their parent. They look random,
 * but the order was chosen to make the shades as different as possible, both
 * here and in charts (see chart-colors.ts). Shades next to each other go in
 * opposite directions. Grays have no hue, so for them only lightness changes.
 */
const HUE_SHIFTS = [-15, 15, -5, 10, -10, 5];

/** How many different shades the sub-tags of one tag can have. After that, they repeat. */
export const SUB_TAG_SHADES = HUE_SHIFTS.length;

/** A shade of a color, with the given OKLab lightness. shade is below SUB_TAG_SHADES. */
export function withShade(color: string, shade: number, lightness: number): string {
  return adjustColor(color, lightness, HUE_SHIFTS[shade]);
}

/** The difference in lightness between shades. */
const SHADE_STEP = 0.06;

/**
 * A sub-tag's color, generated from its parent's. shade is below
 * SUB_TAG_SHADES, and 0 is the closest to the parent's lightness. Shades of light
 * colors get darker and shades of dark colors get lighter, so there's always
 * room for all of them.
 */
export function subTagColor(parentColor: string, shade: number): string {
  const [lightness] = toOklab(parentColor);
  const direction = lightness > 0.6 ? -1 : 1;
  return withShade(parentColor, shade, lightness + direction * SHADE_STEP * (shade + 1));
}
