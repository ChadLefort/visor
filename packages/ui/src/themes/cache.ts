import { hasFields, persistedStore, storedStateScript } from '../state/persisted';

type CachedTheme = { css?: string; syntax?: string; scheme?: string };

const isText = (value: unknown) => typeof value === 'string';

const THEME_CACHE = 'visor:themes:cache';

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

// Pre-paint head script: adoptedStyleSheets avoids React hydration mismatches; guard against router re-runs.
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
