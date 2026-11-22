import { type Scheme, SYNTAX_THEMES, type SyntaxTheme } from '@visor/shared/appearance/themes';
import { createStore, useStore } from 'zustand';

import { themeCache } from './cache';

type Syntax = { theme: SyntaxTheme; themeType: Scheme };

// The theme drawn last on this device, so code paints in the right theme from the start.
const cached = (): Syntax | undefined => {
  const saved = themeCache.getState();
  const theme = SYNTAX_THEMES.find(([id]) => id === saved.syntax)?.[0];
  const scheme = saved.scheme;

  return theme && (scheme === 'dark' || scheme === 'light')
    ? { theme, themeType: scheme }
    : undefined;
};

const syntax = createStore<Syntax>()(() => cached() ?? { theme: 'dark-plus', themeType: 'dark' });

/** Code, diffs and tool output highlight with this Shiki theme. */
export const setSyntaxTheme = (next: Syntax) => {
  const current = syntax.getState();

  if (next.theme === current.theme && next.themeType === current.themeType) return;

  syntax.setState(next, true);
};

/** The syntax theme now, for a request made outside React. */
export const currentSyntaxTheme = () => syntax.getState().theme;

/** The syntax theme and whether it's light or dark, as Pierre's views and Shiki take them. */
export const useSyntaxTheme = () => useStore(syntax);
