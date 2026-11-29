import {
  onAccent,
  PALETTE_KEYS,
  readablePalette,
  TERMINAL_KEYS,
  terminalPalette,
  terminalVariable,
} from '@visor/shared/appearance/themes';
import type { PaletteKey, Scheme, Theme } from '@visor/shared/appearance/themes';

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
