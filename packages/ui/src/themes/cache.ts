import { hasFields, persistedStore, storedStateScript } from '../state/persisted';

/** The theme last drawn on this device: its CSS, and the syntax theme and scheme for code. */
type CachedTheme = { css?: string; syntax?: string; scheme?: string };

const isText = (value: unknown) => typeof value === 'string';

const THEME_CACHE = 'visor:themes:cache';

/**
 * The theme last drawn on this device, so the next page load paints in it, code included, before
 * the dashboard says which theme is chosen. The head script reads it before any module loads.
 */
export const themeCache = persistedStore<CachedTheme>({
  key: THEME_CACHE,
  defaults: {},
  accept: (value): value is CachedTheme =>
    hasFields<CachedTheme>(value, { css: isText, syntax: isText, scheme: isText }),
});

declare global {
  interface Window {
    __visorThemeSheet?: CSSStyleSheet;
  }
}

/**
 * Runs in the page's head before it paints: the cached theme as an adopted stylesheet, which React
 * never sees, so hydration finds the page as the server sent it. The router runs head scripts again
 * on some navigations, so a page that already has its theme sheet keeps it.
 */
export const themeScript = `try {
  const cached = ${storedStateScript(THEME_CACHE)};
  if (!window.__visorThemeSheet && cached && typeof cached.css === 'string') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cached.css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    window.__visorThemeSheet = sheet;
  }
} catch {}`;

export const themeSheet = () => {
  if (window.__visorThemeSheet) return window.__visorThemeSheet;

  const created = new CSSStyleSheet();

  document.adoptedStyleSheets = [...document.adoptedStyleSheets, created];
  window.__visorThemeSheet = created;

  return created;
};
