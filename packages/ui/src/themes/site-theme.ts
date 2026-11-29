import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';

import { hasFields, persistedStore, storedStateScript } from '../state/persisted';
import { themeCache, themeScript, themeSheet } from './cache';
import { themeCss } from './css';

type SiteTheme = { id: string };

const SITE_THEME = 'visor:site:theme';
const SYSTEM_DARK = '(prefers-color-scheme: dark)';

export const AUTO_THEME = 'auto';

const AUTO_THEMES = { dark: 'one-dark', light: 'github-light' } as const;

const builtIn = (id: string) => {
  const theme = BUILT_IN_THEMES.find((each) => each.id === id);

  if (!theme) throw new Error(`Visor has no ${id} theme`);

  return theme;
};

const isChoice = (value: unknown) =>
  value === AUTO_THEME ||
  (typeof value === 'string' && BUILT_IN_THEMES.some((theme) => theme.id === value));

export const siteTheme = persistedStore<SiteTheme>({
  key: SITE_THEME,
  defaults: { id: 'one-dark' },
  accept: (value): value is SiteTheme => hasFields<SiteTheme>(value, { id: isChoice }),
});

export const chosenTheme = (id: string, systemDark: boolean) =>
  builtIn(id === AUTO_THEME ? AUTO_THEMES[systemDark ? 'dark' : 'light'] : id);

export const drawSiteTheme = (theme: Theme) => {
  const css = themeCss(theme);

  themeSheet().replaceSync(css);
  themeCache.setState({ css, syntax: theme.syntax, scheme: theme.scheme });
  document.documentElement.dataset.siteTheme = theme.id;
};

export const followSiteTheme = (draw: (theme: Theme) => void) => {
  const media = matchMedia(SYSTEM_DARK);
  const redraw = () => draw(chosenTheme(siteTheme.getState().id, media.matches));

  redraw();

  const unsubscribe = siteTheme.subscribe(redraw);

  media.addEventListener('change', redraw);

  return () => {
    unsubscribe();
    media.removeEventListener('change', redraw);
  };
};

const AUTO_CSS = {
  [AUTO_THEMES.dark]: themeCss(builtIn(AUTO_THEMES.dark)),
  [AUTO_THEMES.light]: themeCss(builtIn(AUTO_THEMES.light)),
};

export const chosenThemeScript = `(() => {
  const stored = ${storedStateScript(SITE_THEME)}?.id;
  return stored === ${JSON.stringify(AUTO_THEME)} || ${JSON.stringify(BUILT_IN_THEMES.map((theme) => theme.id))}.includes(stored) ? stored : 'one-dark';
})()`;

// Pre-paint head script: for Auto it injects the current system scheme inline because themeCache
// holds whichever scheme was active on the previous visit; themeScript handles non-Auto choices.
export const siteThemeScript = `try {
  const chosen = ${chosenThemeScript};
  const dark = matchMedia(${JSON.stringify(SYSTEM_DARK)}).matches;
  const id = chosen === ${JSON.stringify(AUTO_THEME)} ? (dark ? ${JSON.stringify(AUTO_THEMES.dark)} : ${JSON.stringify(AUTO_THEMES.light)}) : chosen;
  document.documentElement.dataset.siteTheme = id;
  if (chosen === ${JSON.stringify(AUTO_THEME)} && !window.__visorThemeSheet) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(AUTO_CSS)}[id]);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    window.__visorThemeSheet = sheet;
  }
} catch {}
${themeScript}`;
