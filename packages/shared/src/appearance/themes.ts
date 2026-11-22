import * as z from 'zod/mini';

import { SidebarWidthsSchema } from './sidebar-widths';

/** The colors a theme sets. Every other color in the app, hovers and tints included, comes from these. */
export const PALETTE_KEYS = [
  'bg',
  'sidebar',
  'panel',
  'panelDark',
  'panelLight',
  'border',
  'borderSubtle',
  'text',
  'muted',
  'dim',
  'accent',
  'teal',
  'blue',
  'cyan',
  'green',
  'yellow',
  'orange',
  'red',
  'purple',
  'string',
] as const;

export type PaletteKey = (typeof PALETTE_KEYS)[number];

export type Palette = Record<PaletteKey, string>;

export const PALETTE_LABELS: Record<PaletteKey, string> = {
  bg: 'Background',
  sidebar: 'Sidebar',
  panel: 'Panels',
  panelDark: 'Inset panels',
  panelLight: 'Raised panels',
  border: 'Borders',
  borderSubtle: 'Faint borders',
  text: 'Text',
  muted: 'Secondary text',
  dim: 'Faint text',
  accent: 'Accent',
  teal: 'Teal',
  blue: 'Blue',
  cyan: 'Cyan',
  green: 'Green',
  yellow: 'Yellow',
  orange: 'Orange',
  red: 'Red',
  purple: 'Purple',
  string: 'Strings and inline code',
};

/** Shiki's themes for code, diffs and tool output, loaded when a theme first uses one. */
export const SYNTAX_THEMES = [
  ['dark-plus', 'Dark Plus', 'dark'],
  ['one-dark-pro', 'One Dark Pro', 'dark'],
  ['dracula', 'Dracula', 'dark'],
  ['catppuccin-mocha', 'Catppuccin Mocha', 'dark'],
  ['tokyo-night', 'Tokyo Night', 'dark'],
  ['gruvbox-dark-medium', 'Gruvbox Dark', 'dark'],
  ['nord', 'Nord', 'dark'],
  ['rose-pine', 'Rosé Pine', 'dark'],
  ['github-dark', 'GitHub Dark', 'dark'],
  ['catppuccin-latte', 'Catppuccin Latte', 'light'],
  ['github-light', 'GitHub Light', 'light'],
  ['solarized-light', 'Solarized Light', 'light'],
  ['one-light', 'One Light', 'light'],
] as const;

export type SyntaxTheme = (typeof SYNTAX_THEMES)[number][0];

export const SCHEMES = ['dark', 'light'] as const;

export type Scheme = (typeof SCHEMES)[number];

export const TERMINAL_KEYS = [
  'background',
  'foreground',
  'cursor',
  'cursorAccent',
  'selectionBackground',
  'selectionForeground',
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;

export type TerminalPalette = Record<(typeof TERMINAL_KEYS)[number], string>;

export type Theme = {
  id: string;
  name: string;
  scheme: Scheme;
  syntax: SyntaxTheme;
  palette: Palette;
  /** Colors for the terminal alone; whatever's left out is built from the palette. */
  terminal?: Partial<TerminalPalette>;
};

const theme = (
  id: string,
  name: string,
  scheme: Scheme,
  syntax: SyntaxTheme,
  palette: Palette,
  terminal?: Partial<TerminalPalette>,
) => ({ id, name, scheme, syntax, palette, ...(terminal ? { terminal } : {}) }) satisfies Theme;

// Dark+ Pro, as a terminal set up for Dark Plus draws it.
const DARK_PLUS_TERMINAL: Partial<TerminalPalette> = {
  foreground: '#cccccc',
  cursor: '#ffffff',
  cursorAccent: '#000000',
  selectionBackground: '#3a3d41',
  selectionForeground: '#e0e0e0',
  black: '#000000',
  red: '#f44748',
  green: '#4ec9b0',
  yellow: '#dcdcaa',
  blue: '#0a7aca',
  magenta: '#ddb5f2',
  cyan: '#11a8cd',
  white: '#e5e5e5',
  brightBlack: '#666666',
  brightRed: '#ce9178',
  brightGreen: '#4ec9b0',
  brightYellow: '#dcdcaa',
  brightBlue: '#569cd6',
  brightMagenta: '#d970d6',
  brightCyan: '#9cdcfd',
  brightWhite: '#e5e5e5',
};

/**
 * One Dark's palette, the app's own look. The launch surface, Sentinel's static images, the CLI
 * and `base.css`'s defaults all draw from it.
 */
export const ONE_DARK: Palette = {
  bg: '#1b1f24',
  sidebar: '#21252b',
  panel: '#282c34',
  panelDark: '#23272e',
  panelLight: '#30333a',
  border: '#3a404a',
  borderSubtle: '#30353e',
  text: '#eceef2',
  muted: '#afb6c5',
  dim: '#9199a8',
  accent: '#4ec9b0',
  teal: '#4ec9b0',
  blue: '#569cd6',
  cyan: '#9cdcfd',
  green: '#73c991',
  yellow: '#dcdcaa',
  orange: '#ffb86c',
  red: '#ff8e87',
  purple: '#ddb5f2',
  string: '#ce9178',
};

/** One Dark is the app's own look; the rest are popular editor themes, as close as the app allows. */
export const BUILT_IN_THEMES: readonly Theme[] = [
  theme('one-dark', 'One Dark', 'dark', 'dark-plus', ONE_DARK, DARK_PLUS_TERMINAL),
  theme('dracula', 'Dracula', 'dark', 'dracula', {
    bg: '#191a21',
    sidebar: '#21222c',
    panel: '#282a36',
    panelDark: '#21222c',
    panelLight: '#343746',
    border: '#44475a',
    borderSubtle: '#343746',
    text: '#f8f8f2',
    muted: '#d6d7e0',
    dim: '#9aa0c4',
    accent: '#bd93f9',
    teal: '#8be9fd',
    blue: '#8be9fd',
    cyan: '#8be9fd',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    orange: '#ffb86c',
    red: '#ff5555',
    purple: '#ff79c6',
    string: '#f1fa8c',
  }),
  theme('catppuccin-mocha', 'Catppuccin Mocha', 'dark', 'catppuccin-mocha', {
    bg: '#11111b',
    sidebar: '#181825',
    panel: '#1e1e2e',
    panelDark: '#181825',
    panelLight: '#313244',
    border: '#45475a',
    borderSubtle: '#313244',
    text: '#cdd6f4',
    muted: '#bac2de',
    dim: '#a6adc8',
    accent: '#cba6f7',
    teal: '#94e2d5',
    blue: '#89b4fa',
    cyan: '#89dceb',
    green: '#a6e3a1',
    yellow: '#f9e2af',
    orange: '#fab387',
    red: '#f38ba8',
    purple: '#cba6f7',
    string: '#a6e3a1',
  }),
  theme('tokyo-night', 'Tokyo Night', 'dark', 'tokyo-night', {
    bg: '#16161e',
    sidebar: '#1a1b26',
    panel: '#1f2335',
    panelDark: '#1a1b26',
    panelLight: '#292e42',
    border: '#3b4261',
    borderSubtle: '#292e42',
    text: '#c0caf5',
    muted: '#a9b1d6',
    dim: '#8089b3',
    accent: '#7aa2f7',
    teal: '#73daca',
    blue: '#7aa2f7',
    cyan: '#7dcfff',
    green: '#9ece6a',
    yellow: '#e0af68',
    orange: '#ff9e64',
    red: '#f7768e',
    purple: '#bb9af7',
    string: '#9ece6a',
  }),
  theme('gruvbox-dark', 'Gruvbox Dark', 'dark', 'gruvbox-dark-medium', {
    bg: '#1d2021',
    sidebar: '#232526',
    panel: '#282828',
    panelDark: '#242424',
    panelLight: '#3c3836',
    border: '#504945',
    borderSubtle: '#3c3836',
    text: '#ebdbb2',
    muted: '#d5c4a1',
    dim: '#bdae93',
    accent: '#8ec07c',
    teal: '#8ec07c',
    blue: '#83a598',
    cyan: '#8ec07c',
    green: '#b8bb26',
    yellow: '#fabd2f',
    orange: '#fe8019',
    red: '#fb4934',
    purple: '#d3869b',
    string: '#b8bb26',
  }),
  theme('nord', 'Nord', 'dark', 'nord', {
    bg: '#242933',
    sidebar: '#292e39',
    panel: '#2e3440',
    panelDark: '#2a2f3a',
    panelLight: '#3b4252',
    border: '#4c566a',
    borderSubtle: '#3b4252',
    text: '#eceff4',
    muted: '#d8dee9',
    dim: '#aab3c4',
    accent: '#88c0d0',
    teal: '#8fbcbb',
    blue: '#81a1c1',
    cyan: '#88c0d0',
    green: '#a3be8c',
    yellow: '#ebcb8b',
    orange: '#d08770',
    red: '#bf616a',
    purple: '#b48ead',
    string: '#a3be8c',
  }),
  theme('rose-pine', 'Rosé Pine', 'dark', 'rose-pine', {
    bg: '#191724',
    sidebar: '#1c1a29',
    panel: '#1f1d2e',
    panelDark: '#1c1a29',
    panelLight: '#26233a',
    border: '#403d52',
    borderSubtle: '#26233a',
    text: '#e0def4',
    muted: '#c9c5e3',
    dim: '#908caa',
    accent: '#c4a7e7',
    teal: '#9ccfd8',
    blue: '#3e8fb0',
    cyan: '#9ccfd8',
    green: '#9ccfd8',
    yellow: '#f6c177',
    orange: '#ebbcba',
    red: '#eb6f92',
    purple: '#c4a7e7',
    string: '#f6c177',
  }),
  theme('github-dark', 'GitHub Dark', 'dark', 'github-dark', {
    bg: '#010409',
    sidebar: '#0d1117',
    panel: '#161b22',
    panelDark: '#0d1117',
    panelLight: '#21262d',
    border: '#30363d',
    borderSubtle: '#21262d',
    text: '#e6edf3',
    muted: '#b1bac4',
    dim: '#9198a1',
    accent: '#2f81f7',
    teal: '#39c5cf',
    blue: '#58a6ff',
    cyan: '#39c5cf',
    green: '#3fb950',
    yellow: '#d29922',
    orange: '#db6d28',
    red: '#f85149',
    purple: '#a371f7',
    string: '#a5d6ff',
  }),
  theme('catppuccin-latte', 'Catppuccin Latte', 'light', 'catppuccin-latte', {
    bg: '#dce0e8',
    sidebar: '#e6e9ef',
    panel: '#eff1f5',
    panelDark: '#e6e9ef',
    panelLight: '#ccd0da',
    border: '#bcc0cc',
    borderSubtle: '#ccd0da',
    text: '#4c4f69',
    muted: '#5c5f77',
    dim: '#6c6f85',
    accent: '#8839ef',
    teal: '#179299',
    blue: '#1e66f5',
    cyan: '#04a5e5',
    green: '#40a02b',
    yellow: '#df8e1d',
    orange: '#fe640b',
    red: '#d20f39',
    purple: '#8839ef',
    string: '#40a02b',
  }),
  theme('github-light', 'GitHub Light', 'light', 'github-light', {
    bg: '#eaeef2',
    sidebar: '#f6f8fa',
    panel: '#ffffff',
    panelDark: '#f6f8fa',
    panelLight: '#eaeef2',
    border: '#d0d7de',
    borderSubtle: '#d8dee4',
    text: '#1f2328',
    muted: '#424a53',
    dim: '#59636e',
    accent: '#0969da',
    teal: '#1b7c83',
    blue: '#0969da',
    cyan: '#1b7c83',
    green: '#1a7f37',
    yellow: '#9a6700',
    orange: '#bc4c00',
    red: '#d1242f',
    purple: '#8250df',
    string: '#0a3069',
  }),
  theme('solarized-light', 'Solarized Light', 'light', 'solarized-light', {
    bg: '#eee8d5',
    sidebar: '#f5efdc',
    panel: '#fdf6e3',
    panelDark: '#f5efdc',
    panelLight: '#e9e2cb',
    border: '#d3cbb7',
    borderSubtle: '#e4ddc8',
    text: '#073642',
    muted: '#475b62',
    dim: '#586e75',
    accent: '#268bd2',
    teal: '#2aa198',
    blue: '#268bd2',
    cyan: '#2aa198',
    green: '#859900',
    yellow: '#b58900',
    orange: '#cb4b16',
    red: '#dc322f',
    purple: '#6c71c4',
    string: '#2aa198',
  }),
];

export const DEFAULT_THEME_ID = 'one-dark';

export const MAX_CUSTOM_THEMES = 20;
export const MAX_THEME_NAME = 40;

const SYNTAX_IDS = SYNTAX_THEMES.map(([id]) => id);

/** A theme the owner made: a fresh id, a short name and a full palette. */
export const CustomThemeSchema = z.object({
  id: z.string().check(z.regex(/^custom-[a-z0-9-]{1,40}$/)),
  name: z.string().check(
    z.refine((name) => name.trim().length > 0),
    z.maxLength(MAX_THEME_NAME),
  ),
  scheme: z.enum(['dark', 'light']),
  syntax: z.enum(SYNTAX_IDS),
  palette: z.looseRecord(z.enum(PALETTE_KEYS), z.string().check(z.regex(/^#[0-9a-f]{6}$/))),
});

const copyTheme = ({
  id,
  name,
  scheme,
  syntax,
  palette,
}: z.infer<typeof CustomThemeSchema>): Theme => ({
  id,
  name: name.trim(),
  scheme,
  syntax,
  palette: Object.fromEntries(PALETTE_KEYS.map((key) => [key, palette[key]])) as Palette,
});

const known = ({ theme, custom }: { theme: string; custom: { id: string }[] }) =>
  custom.some((item) => item.id === theme) || BUILT_IN_THEMES.some((item) => item.id === theme);

/**
 * The owner's themes, sidebar layout and which side their messages sit on, shared by every device
 * and linked instance.
 */
export const AppearanceSchema = z.pipe(
  z
    .object({
      theme: z.string(),
      custom: z.array(CustomThemeSchema).check(
        z.maxLength(MAX_CUSTOM_THEMES),
        z.refine((custom) => new Set(custom.map((item) => item.id)).size === custom.length),
      ),
      sidebarDensity: z.optional(z.enum(['comfortable', 'compact'])),
      sidebarWidths: z.optional(SidebarWidthsSchema),
      /** The owner's messages on the right and replies on the left, as a messaging app has them. */
      messageSides: z.optional(z.boolean()),
    })
    .check(z.refine(known)),
  z.transform(({ theme, custom, sidebarDensity, sidebarWidths, messageSides }) => ({
    theme,
    custom: custom.map(copyTheme),
    ...(sidebarDensity ? { sidebarDensity } : {}),
    ...(sidebarWidths ? { sidebarWidths } : {}),
    ...(messageSides ? { messageSides } : {}),
  })),
);

export type Appearance = z.infer<typeof AppearanceSchema>;

export const DEFAULT_APPEARANCE: Appearance = { theme: DEFAULT_THEME_ID, custom: [] };

/** The owner's appearance, checked: known or custom theme ids only, and well-formed themes. */
export const parseAppearance = (value: unknown): Appearance | undefined => {
  const parsed = AppearanceSchema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
};

/** The theme to draw with: the chosen one, or One Dark when it's gone. */
export const resolveTheme = ({ theme: chosen, custom }: Appearance): Theme =>
  custom.find((item) => item.id === chosen) ??
  BUILT_IN_THEMES.find((item) => item.id === chosen) ??
  (BUILT_IN_THEMES[0] as Theme);

/** A `#rrggbb` color's red, green and blue, 0 to 255. */
export const channels = (hex: string) =>
  [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));

/** A `#rrggbb` color's WCAG relative luminance, 0 for black to 1 for white. */
export const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = channels(hex).map((value) => {
    const channel = value / 255;

    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG's contrast ratio between two hex colors. */
export const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];

  return (light + 0.05) / (dark + 0.05);
};

/** A badge's text: `dark` on a badge lighter than `lightest`, `light` on a darker one, whatever the theme. */
export const BADGE_INK = { lightest: 0.18, dark: ONE_DARK.bg, light: '#ffffff' };

/** The text on a badge of `hex`. */
export const badgeInk = (hex: string) =>
  luminance(hex) > BADGE_INK.lightest ? BADGE_INK.dark : BADGE_INK.light;

/** `from` moved `share` of the way to `to`, as `#rrggbb`. */
export const mixHex = (from: string, to: string, share: number) =>
  `#${channels(from)
    .map((value, index) => Math.round(value + ((channels(to)[index] ?? 0) - value) * share))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

// Colors drawn as text, which must read on every surface they sit on.
const TEXT_KEYS = [
  'text',
  'muted',
  'dim',
  'accent',
  'teal',
  'blue',
  'cyan',
  'green',
  'yellow',
  'orange',
  'red',
  'purple',
  'string',
] as const satisfies readonly PaletteKey[];

const SURFACES = ['bg', 'sidebar', 'panel', 'panelDark'] as const satisfies readonly PaletteKey[];

const READABLE = 4.5;

/**
 * A hex color nudged toward black on a light theme or white on a dark one until it reads at WCAG
 * AA (4.5:1) on every surface, keeping its hue. One that already reads is left as it is.
 */
export const readableColor = (
  color: string,
  { palette, scheme }: Pick<Theme, 'palette' | 'scheme'>,
) => {
  const toward = scheme === 'light' ? '#000000' : '#ffffff';

  const reads = (value: string) =>
    SURFACES.every((surface) => contrast(value, palette[surface]) >= READABLE);

  let adjusted = color;
  let share = 0;

  while (!reads(adjusted) && share < 1) {
    share = Math.min(1, share + 0.05);
    adjusted = mixHex(color, toward, share);
  }

  return adjusted;
};

/**
 * The palette as it draws: each text color made readable on every surface, so a theme's mid-tone
 * yellows and blues stay readable.
 */
export const readablePalette = (theme: Pick<Theme, 'palette' | 'scheme'>) => {
  const adjusted = { ...theme.palette };

  for (const key of TEXT_KEYS) adjusted[key] = readableColor(theme.palette[key], theme);

  return adjusted;
};

/** A theme's terminal colors: its own, with the rest built from its readable palette. */
export const terminalPalette = (
  { terminal }: Pick<Theme, 'terminal'>,
  palette: Palette,
): TerminalPalette => ({
  background: palette.panel,
  foreground: palette.text,
  cursor: palette.accent,
  cursorAccent: palette.bg,
  selectionBackground: palette.border,
  selectionForeground: palette.text,
  black: palette.panel,
  red: palette.red,
  green: palette.green,
  yellow: palette.yellow,
  blue: palette.blue,
  magenta: palette.purple,
  cyan: palette.cyan,
  white: palette.muted,
  brightBlack: palette.dim,
  brightRed: palette.red,
  brightGreen: palette.green,
  brightYellow: palette.yellow,
  brightBlue: palette.blue,
  brightMagenta: palette.purple,
  brightCyan: palette.cyan,
  brightWhite: palette.text,
  ...terminal,
});

/** The CSS variable a terminal color is drawn from, like `--terminal-bright-red`. */
export const terminalVariable = (key: keyof TerminalPalette) =>
  `--terminal-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

/** Text on the accent: whichever of the background, the text color and white reads best on it. */
export const onAccent = (palette: Palette) =>
  [palette.bg, palette.text, '#ffffff'].reduce((best, color) =>
    contrast(color, palette.accent) > contrast(best, palette.accent) ? color : best,
  );
