import { BUILT_IN_THEMES, readablePalette } from '@visor/shared/appearance/themes';
import type { SyntaxTheme, Theme } from '@visor/shared/appearance/themes';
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
    code: palette.string,
  };
};

export type CliColors = ReturnType<typeof cliColors>;

export type CliColor = keyof CliColors;

export const DEFAULT_THEME = BUILT_IN_THEMES[0];

const DEFAULT_COLORS = cliColors(DEFAULT_THEME);

type Worn = { colors: CliColors; syntax: SyntaxTheme };

const useWorn = create<Worn>()(() => ({ colors: DEFAULT_COLORS, syntax: DEFAULT_THEME.syntax }));

export const useHex = () => useWorn((state) => state.colors);

export const useSyntaxTheme = () => useWorn((state) => state.syntax);

export const currentColors = () => useWorn.getState().colors;

export const wearTheme = (theme: Pick<Theme, 'palette' | 'scheme' | 'syntax'>) => {
  const worn = currentColors();
  const colors = cliColors(theme);
  const same = JSON.stringify(colors) === JSON.stringify(worn);

  useWorn.setState({ colors: same ? worn : colors, syntax: theme.syntax });
};

const isRole = (color: string): color is CliColor => Object.hasOwn(DEFAULT_COLORS, color);

// oxlint-disable-next-line visor/comments -- cli-shared may not import @visor/ui, which owns the marks
// The brand colors the app's provider marks use. Its GitHub mark has none, so Copilot's blue is
// the CLI's own.
export const providerColors = {
  openai: '#10A37F',
  codex: '#10A37F',
  'github-copilot': '#3B82F6',
  anthropic: '#D97757',
  antigravity: '#3186FF',
  other: '#94A3B8',
  jira: '#2684FF',
} as const;

export type Paint = CliColor | (typeof providerColors)[keyof typeof providerColors];

export const paint = (hex: CliColors, color: Paint): string => (isRole(color) ? hex[color] : color);
