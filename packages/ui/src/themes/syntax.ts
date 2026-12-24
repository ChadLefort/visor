import { autoTheme, SYNTAX_THEMES } from '@visor/shared/appearance/themes';
import type { Scheme, SyntaxTheme } from '@visor/shared/appearance/themes';
import { createStore, useStore } from 'zustand';

import { themeCache } from './cache';
import { systemScheme } from './system-scheme';

type Syntax = { theme: SyntaxTheme; themeType: Scheme };

const cached = (): Syntax | undefined => {
  const saved = themeCache.getState();
  const theme = SYNTAX_THEMES.find(([id]) => id === saved.syntax)?.[0];
  const scheme = saved.scheme;

  return theme && (scheme === 'dark' || scheme === 'light')
    ? { theme, themeType: scheme }
    : undefined;
};

const fromSystem = (): Syntax => {
  const { syntax: theme, scheme: themeType } = autoTheme(systemScheme());

  return { theme, themeType };
};

const syntax = createStore<Syntax>()(() => cached() ?? fromSystem());

export const setSyntaxTheme = (next: Syntax) => {
  const current = syntax.getState();

  if (next.theme === current.theme && next.themeType === current.themeType) return;

  syntax.setState(next, true);
};

export const currentSyntaxTheme = () => syntax.getState().theme;

export const useSyntaxTheme = () => useStore(syntax);
