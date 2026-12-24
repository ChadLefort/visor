import { codeSurfaces } from '@visor/shared/appearance/code-surfaces';
import {
  autoTheme,
  onAccent,
  PALETTE_KEYS,
  readablePalette,
  TERMINAL_KEYS,
  terminalPalette,
  terminalVariable,
} from '@visor/shared/appearance/themes';
import type { PaletteKey, Scheme, Theme } from '@visor/shared/appearance/themes';

import { SYSTEM_LIGHT } from './system-scheme';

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

const SHADOWS: Record<Scheme, [string, string][]> = {
  dark: [
    ['--shadow-raised', '0 1px 2px #0005'],
    ['--shadow-popover', '0 8px 24px #0006'],
  ],
  light: [
    ['--shadow-raised', '0 1px 2px #0000001a'],
    ['--shadow-popover', '0 8px 24px #00000024'],
  ],
};

export const themeDeclarations = (theme: Theme): [string, string][] => {
  const palette = readablePalette(theme);
  const terminal = terminalPalette(theme, palette);
  const code = codeSurfaces(theme);

  return [
    ...PALETTE_KEYS.map((key): [string, string] => [`--${VARIABLES[key]}`, palette[key]]),
    ...TERMINAL_KEYS.map((key): [string, string] => [terminalVariable(key), terminal[key]]),
    ['--on-accent', onAccent(palette)],
    ['--code-added-word', code.addedWord],
    ['--code-removed-word', code.removedWord],
    ['--code-selected', code.selected],
    ['color-scheme', theme.scheme],
    ...SHADOWS[theme.scheme],
  ];
};

export const themeCss = (theme: Theme) =>
  `:root{${themeDeclarations(theme)
    .map(([name, value]) => `${name}:${value}`)
    .join(';')}}`;

export const autoThemeCss = `${themeCss(autoTheme('dark'))}@media ${SYSTEM_LIGHT}{${themeCss(autoTheme('light'))}}`;
