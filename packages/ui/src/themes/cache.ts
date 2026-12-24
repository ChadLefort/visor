import * as z from 'zod/mini';

import { persistedStore, storedStateScript } from '../state/persisted';

const CachedThemeSchema = z.object({
  css: z.optional(z.string()),
  syntax: z.optional(z.string()),
  scheme: z.optional(z.string()),
  dots: z.optional(z.boolean()),
});

const THEME_CACHE = 'visor:themes:cache';

export const themeCache = persistedStore<z.infer<typeof CachedThemeSchema>>({
  key: THEME_CACHE,
  defaults: {},
  schema: CachedThemeSchema,
});

export const keepTheme = (theme: z.infer<typeof CachedThemeSchema>) => {
  themeCache.setState(theme);
  document.documentElement.toggleAttribute('data-dots', theme.dots === true);
};

declare global {
  interface Window {
    __visorThemeSheet?: CSSStyleSheet;
  }
}

// Pre-paint head script: adoptedStyleSheets avoids React hydration mismatches; guard against router re-runs.
export const themeScript = (uncached = '') => `try {
  const cached = ${storedStateScript(THEME_CACHE)};
  const css = cached?.css ?? ${JSON.stringify(uncached)};
  if (cached?.dots === true) document.documentElement.dataset.dots = '';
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
