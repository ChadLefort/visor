import {
  onAccent,
  PALETTE_KEYS,
  type PaletteKey,
  readablePalette,
  type Scheme,
  TERMINAL_KEYS,
  terminalPalette,
  terminalVariable,
  type Theme,
} from '@visor/shared/appearance/themes';

// The CSS variables each palette color sets (base.css); the rest derive from these (tokens.css).
const VARIABLES: Record<PaletteKey, string> = {
  bg: 'bg-solid',
  sidebar: 'sidebar-solid',
  panel: 'panel-solid',
  panelDark: 'panel-dark-solid',
  panelLight: 'panel-light',
  border: 'border',
  borderSubtle: 'border-subtle',
  text: 'text',
  muted: 'muted',
  dim: 'dim',
  accent: 'accent',
  teal: 'teal',
  blue: 'blue',
  cyan: 'cyan',
  green: 'green',
  yellow: 'yellow',
  orange: 'orange',
  red: 'red',
  purple: 'purple',
  string: 'string',
};

// A light page wants softer shadows than a dark one.
const SHADOWS: Record<Scheme, string> = {
  dark: '--shadow-raised:0 1px 2px #0005;--shadow-popover:0 8px 24px #0006',
  light: '--shadow-raised:0 1px 2px #0000001a;--shadow-popover:0 8px 24px #00000024',
};

export const themeCss = (theme: Theme) => {
  const palette = readablePalette(theme);
  const colors = PALETTE_KEYS.map((key) => `--${VARIABLES[key]}:${palette[key]}`).join(';');
  const terminal = terminalPalette(theme, palette);

  const terminalColors = TERMINAL_KEYS.map(
    (key) => `${terminalVariable(key)}:${terminal[key]}`,
  ).join(';');

  return `:root{${colors};${terminalColors};--on-accent:${onAccent(palette)};color-scheme:${theme.scheme};${SHADOWS[theme.scheme]}}`;
};
