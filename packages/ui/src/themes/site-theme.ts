import { BUILT_IN_THEMES, type Theme } from '@visor/shared/appearance/themes';

import { hasFields, persistedStore, storedStateScript } from '../state/persisted';
import { themeCache, themeScript, themeSheet } from './cache';
import { themeCss } from './css';

/** A built-in theme's id, or Auto, which follows the system's light or dark mode. */
type SiteTheme = { id: string };

const SITE_THEME = 'visor:site:theme';
const SYSTEM_DARK = '(prefers-color-scheme: dark)';

export const AUTO_THEME = 'auto';

// Auto draws Visor's own look on a dark system and GitHub Light on a light one.
const AUTO_THEMES = { dark: 'one-dark', light: 'github-light' } as const;

const builtIn = (id: string) => {
  const theme = BUILT_IN_THEMES.find((each) => each.id === id);

  if (!theme) throw new Error(`Visor has no ${id} theme`);

  return theme;
};

/** Auto or a built-in theme's id; anything else, like a theme Visor no longer ships, gives One Dark. */
const isChoice = (value: unknown) =>
  value === AUTO_THEME ||
  (typeof value === 'string' && BUILT_IN_THEMES.some((theme) => theme.id === value));

/**
 * The theme a visitor picked for the site and the docs, which share it. The shared theme cache
 * holds only what to draw, so this keeps which one it was.
 */
export const siteTheme = persistedStore<SiteTheme>({
  key: SITE_THEME,
  defaults: { id: 'one-dark' },
  accept: (value): value is SiteTheme => hasFields<SiteTheme>(value, { id: isChoice }),
});

/** The theme a choice draws, Auto's by whether the system is dark. */
export const chosenTheme = (id: string, systemDark: boolean) =>
  builtIn(id === AUTO_THEME ? AUTO_THEMES[systemDark ? 'dark' : 'light'] : id);

/**
 * Draws the page in a theme as the app's drawTheme does, and caches it the same way, so the head
 * script paints the next visit in it before anything loads. <html> names it for styles that pick
 * by theme, like the docs' code blocks.
 */
export const drawSiteTheme = (theme: Theme) => {
  const css = themeCss(theme);

  themeSheet().replaceSync(css);
  themeCache.setState({ css, syntax: theme.syntax, scheme: theme.scheme });
  document.documentElement.dataset.siteTheme = theme.id;
};

/**
 * Draws the chosen theme now and again whenever the choice changes, here or in another tab, or the
 * system turns light or dark. Returns the unsubscribe.
 */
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

/** A script expression for the stored choice, checked as the store checks it, for head scripts. */
export const chosenThemeScript = `(() => {
  const stored = ${storedStateScript(SITE_THEME)}?.id;
  return stored === ${JSON.stringify(AUTO_THEME)} || ${JSON.stringify(BUILT_IN_THEMES.map((theme) => theme.id))}.includes(stored) ? stored : 'one-dark';
})()`;

/**
 * Runs in the page's head before it paints and names the chosen theme on <html>. With Auto, it
 * paints the system's theme itself, since the cache holds whichever the system was last time; then
 * themeScript paints any other choice from the cache.
 */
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
