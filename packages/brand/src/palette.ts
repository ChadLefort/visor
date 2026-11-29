import { ONE_DARK } from '@visor/shared/appearance/themes';

// Images of Visor have no theme to follow, so they draw in One Dark's colours. Theme tokens stay in
// @visor/ui; these are only the colours the brand's own images use.

export const LAUNCH_BACKGROUND = ONE_DARK.panel;

export const BRAND_COLORS = {
  /** The banner's ground, a shade under One Dark's page so the glow reads. */
  ink: '#111419',
  accent: ONE_DARK.accent,
  text: ONE_DARK.text,
  muted: ONE_DARK.muted,
  border: ONE_DARK.border,
  /** A skipped stage, quieter than `dim`. */
  skipped: '#5c6370',
} as const;
