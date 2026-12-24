import {
  AUTO_THEME,
  AUTO_THEMES,
  BUILT_IN_THEMES,
  readablePalette,
} from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';
import { persistedStore, storedStateScript } from '@visor/ui/state/persisted';
import { paintTheme, themeCache, themeScript } from '@visor/ui/themes/cache';
import { themeCss } from '@visor/ui/themes/css';
import * as z from 'zod/mini';

type SiteTheme = { id: string };

const SITE_THEME = 'visor:site:theme';
const SYSTEM_DARK = '(prefers-color-scheme: dark)';

const builtIn = (id: string) => {
  const theme = BUILT_IN_THEMES.find((each) => each.id === id);

  if (!theme) throw new Error(`Visor has no ${id} theme`);

  return theme;
};

const isChoice = (value: string) =>
  value === AUTO_THEME || BUILT_IN_THEMES.some((theme) => theme.id === value);

export const siteTheme = persistedStore<SiteTheme>({
  key: SITE_THEME,
  defaults: { id: AUTO_THEME },
  schema: z.object({ id: z.optional(z.string().check(z.refine(isChoice))) }),
});

const chosenTheme = (id: string, systemDark: boolean) =>
  builtIn(id === AUTO_THEME ? AUTO_THEMES[systemDark ? 'dark' : 'light'] : id);

export const AUTO_COLORS = {
  dark: readablePalette(builtIn(AUTO_THEMES.dark)).bg,
  light: readablePalette(builtIn(AUTO_THEMES.light)).bg,
};

export const drawSiteTheme = (theme: Theme) => {
  const css = themeCss(theme);

  document.documentElement.dataset.siteTheme = theme.id;

  for (const meta of document.querySelectorAll('meta[name=theme-color]')) {
    meta.setAttribute('content', readablePalette(theme).bg);
  }

  paintTheme(css);
  themeCache.setState({ css, syntax: theme.syntax, scheme: theme.scheme });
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

const chosenThemeScript = `(() => {
  const stored = ${storedStateScript(SITE_THEME)}?.id;
  return ${JSON.stringify(BUILT_IN_THEMES.map((theme) => theme.id))}.includes(stored) ? stored : ${JSON.stringify(AUTO_THEME)};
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
${themeScript()}`;
