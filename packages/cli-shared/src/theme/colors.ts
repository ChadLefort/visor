import { BUILT_IN_THEMES, readablePalette, type Theme } from '@visor/shared/appearance/themes';
import chalk from 'chalk';
import { create } from 'zustand';

// The terminal maps ANSI color names to its own palette.
export const colors = {
  primary: chalk.blueBright,
  text: chalk.white,
  secondary: chalk.whiteBright,
  muted: chalk.gray,
  success: chalk.green,
  error: chalk.red,
  warn: chalk.yellow,
  border: chalk.blueBright,
} as const;

/**
 * The CLI's colour roles from a theme: its palette, with text colours made readable as the app
 * makes them. The TUI fills its background with the panel, so a light theme reads too.
 */
export const cliColors = (theme: Pick<Theme, 'palette' | 'scheme'>) => {
  const palette = readablePalette(theme);

  return {
    panel: palette.panel,
    primary: palette.accent, // focus, selection and running
    text: palette.text,
    secondary: palette.muted,
    muted: palette.dim,
    success: palette.green,
    error: palette.red,
    warn: palette.yellow,
    border: palette.border,
    borderMuted: palette.borderSubtle,
    inputBg: palette.panelDark,
    focusBg: palette.panelLight,
    purple: palette.purple,
    info: palette.cyan,
    blue: palette.blue, // headings, links and keys
    orange: palette.orange,
  };
};

export type CliColors = ReturnType<typeof cliColors>;

export type CliColor = keyof CliColors;

/** One Dark, the theme the CLI wears until it hears the owner's, or when Visor isn't running. */
export const DEFAULT_THEME = BUILT_IN_THEMES[0] as Theme;

const DEFAULT_COLORS = cliColors(DEFAULT_THEME);

const useColorStore = create<{ colors: CliColors }>()(() => ({ colors: DEFAULT_COLORS }));

/**
 * Hex colours for OpenTUI fg/bg props, in the theme the owner chose in Visor. A component reads
 * them as it renders, so a new theme redraws it in place; a helper takes them from its caller.
 */
export const useHex = () => useColorStore((state) => state.colors);

/** The colours now, for code outside React. */
export const currentColors = () => useColorStore.getState().colors;

/** Wears these colours, redrawing whatever reads them unless they're the ones already worn. */
export const wearColors = (colors: CliColors) => {
  if (JSON.stringify(colors) !== JSON.stringify(currentColors()))
    useColorStore.setState({ colors });
};

const isRole = (color: string): color is CliColor => Object.hasOwn(DEFAULT_COLORS, color);

export const providerColors = {
  openai: '#10B981',
  codex: '#10B981',
  'github-copilot': '#3B82F6',
  anthropic: '#D4A27F',
  antigravity: '#3186FF',
  // A usage provider without a colour of its own.
  other: '#94A3B8',
  jira: '#2684FF',
} as const;

/** A colour kept in a table: a role, which follows the theme, or a provider's own colour. */
export type Paint = CliColor | (typeof providerColors)[keyof typeof providerColors];

export const paint = (hex: CliColors, color: Paint): string => (isRole(color) ? hex[color] : color);
