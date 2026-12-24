import * as z from 'zod/mini';

import { persistedStore, storedStateScript } from '../state/persisted';

const CachedThemeSchema = z.object({
  css: z.optional(z.string()),
  syntax: z.optional(z.string()),
  scheme: z.optional(z.string()),
});

const THEME_CACHE = 'visor:themes:cache';

export const themeCache = persistedStore<z.infer<typeof CachedThemeSchema>>({
  key: THEME_CACHE,
  defaults: {},
  schema: CachedThemeSchema,
});

declare global {
  interface Window {
    __visorThemeSheet?: CSSStyleSheet;
  }
}

// Pre-paint head script: adoptedStyleSheets avoids React hydration mismatches; guard against router re-runs.
export const themeScript = (uncached = '') => `try {
  const css = ${storedStateScript(THEME_CACHE)}?.css ?? ${JSON.stringify(uncached)};
  if (!window.__visorThemeSheet && css && typeof css === 'string') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    window.__visorThemeSheet = sheet;
  }
} catch {}`;

const themeSheet = () => {
  if (window.__visorThemeSheet) return window.__visorThemeSheet;

  const created = new CSSStyleSheet();

  document.adoptedStyleSheets = [...document.adoptedStyleSheets, created];
  window.__visorThemeSheet = created;

  return created;
};

const painted = new Set<() => void>();

export const paintTheme = (css: string) => {
  themeSheet().replaceSync(css);

  for (const repaint of painted) repaint();
};

export const onThemePainted = (repaint: () => void) => {
  painted.add(repaint);

  return () => {
    painted.delete(repaint);
  };
};
