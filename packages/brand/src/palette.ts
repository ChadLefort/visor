import { ONE_DARK } from '@visor/shared/appearance/themes';

// Images of Visor have no theme to follow, so they draw in One Dark's colours. Theme tokens stay in
// @visor/ui; these are only the colours the brand's own images use.

export const LAUNCH_BACKGROUND = ONE_DARK.panel;

export const BRAND_COLORS = {
  ink: '#111419',
  accent: ONE_DARK.accent,
  text: ONE_DARK.text,
  muted: ONE_DARK.muted,
  border: ONE_DARK.border,
  skipped: '#5c6370',
} as const;
