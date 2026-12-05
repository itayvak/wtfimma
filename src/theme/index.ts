import { createTheme, type Theme } from "anvilui";
import material from "./material-theme.json";

// The app's colors come from a Material Theme Builder export
// (material-theme.json). To change them, re-export from the builder and
// replace that file.

type Scheme = (typeof material.schemes)["light"];

// Material has no warning/success roles, so they come from AnvilUI's own
// generator for the same seed, which keeps them distinct from a yellow brand.
const generated = createTheme(material.seed);

/**
 * Maps a Material scheme onto AnvilUI's roles, the same way AnvilUI's default
 * theme maps Material's baseline scheme (see `baseLightTheme` / `baseDarkTheme`).
 */
function fromMaterial(s: Scheme, mode: "light" | "dark"): Theme {
  const light = mode === "light";
  const status = light ? generated.light : generated.dark;
  return {
    background: s.surface,
    onBackground: s.onSurface,
    onBackgroundMuted: s.onSurfaceVariant,
    container: light ? s.surfaceContainer : s.surfaceContainerHigh,
    onContainer: s.onSurface,
    surface: s.surfaceContainerLow,
    onSurface: light ? s.onSurfaceVariant : s.onSurface,
    outline: light ? s.outlineVariant : s.outline,
    divider: light ? s.surfaceContainerHighest : s.outlineVariant,

    primary: s.primary,
    onPrimary: s.onPrimary,
    primaryContainer: s.primaryContainer,
    onPrimaryContainer: s.onPrimaryContainer,

    tonal: s.secondaryContainer,
    onTonal: s.onSecondaryContainer,
    tonalContainer: s.secondaryContainer,
    onTonalContainer: light ? s.onSecondaryFixed : s.onSecondaryContainer,

    error: s.error,
    onError: s.onError,
    errorContainer: s.errorContainer,
    onErrorContainer: s.onErrorContainer,

    warning: status.warning,
    onWarning: status.onWarning,
    warningContainer: status.warningContainer,
    onWarningContainer: status.onWarningContainer,
    success: status.success,
    onSuccess: status.onSuccess,
    successContainer: status.successContainer,
    onSuccessContainer: status.onSuccessContainer,

    inverseSurface: s.inverseSurface,
    inverseOnSurface: s.inverseOnSurface,
    inversePrimary: s.inversePrimary,
    // Same as AnvilUI's defaults: black at 30% (light) / 60% (dark)
    ...(light ? {} : { shadow: "rgb(0 0 0 / 0.6)", scrim: "rgb(0 0 0 / 0.6)" }),
  };
}

export const lightTheme = fromMaterial(material.schemes.light, "light");
export const darkTheme = fromMaterial(material.schemes.dark, "dark");
