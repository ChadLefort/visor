import { afterEach, expect, it } from 'bun:test';

import { memoryStorage } from '@visor/testing/memory-storage.fixture';
import { themeCache } from '@visor/ui/themes/cache';

import { followSiteTheme, siteTheme, siteThemeScript } from './site-theme';

memoryStorage();

afterEach(() => {
  for (const name of ['window', 'document', 'CSSStyleSheet', 'matchMedia']) {
    Reflect.deleteProperty(globalThis, name);
  }
});

const page = (systemDark: boolean) => {
  const replaced: string[] = [];

  const document = {
    adoptedStyleSheets: [] as unknown[],
    documentElement: { dataset: {} as DOMStringMap },
  };

  Object.assign(globalThis, {
    window: Object.create(null),
    document,
    matchMedia: () => ({ matches: systemDark }),
    CSSStyleSheet: class {
      replaceSync(css: string) {
        replaced.push(css);
      }
    },
  });

  return { replaced, dataset: document.documentElement.dataset };
};

const drawn = (id: string, systemDark: boolean) => {
  const ids: string[] = [];

  siteTheme.setState({ id });
  Object.assign(globalThis, {
    matchMedia: () => ({
      matches: systemDark,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
  followSiteTheme((theme) => ids.push(theme.id))();

  return ids;
};

it('draws Auto in One Dark on a dark system and GitHub Light on a light one', () => {
  expect(drawn('auto', true)).toEqual(['one-dark']);
  expect(drawn('auto', false)).toEqual(['github-light']);
  expect(drawn('dracula', false)).toEqual(['dracula']);
});

it("paints Auto in the system's theme, not the one cached last time", () => {
  siteTheme.setState({ id: 'auto' });
  themeCache.setState({ css: ':root{--bg-solid:#000}' });

  const { replaced, dataset } = page(false);

  new Function(siteThemeScript)();

  expect(dataset.siteTheme).toBe('github-light');
  expect(replaced).toHaveLength(1);
  expect(replaced[0]).toContain('color-scheme:light');
});

it('paints any other choice from the cache and names it', () => {
  siteTheme.setState({ id: 'dracula' });
  themeCache.setState({ css: ':root{--bg-solid:#191a21}' });

  const { replaced, dataset } = page(false);

  new Function(siteThemeScript)();

  expect(dataset.siteTheme).toBe('dracula');
  expect(replaced).toEqual([':root{--bg-solid:#191a21}']);
});

it('follows the system until a theme it knows is picked', () => {
  const first = page(false);

  localStorage.removeItem('visor:site:theme');
  new Function(siteThemeScript)();
  expect(first.dataset.siteTheme).toBe('github-light');

  const later = page(true);

  localStorage.setItem(
    'visor:site:theme',
    JSON.stringify({ state: { id: 'retired' }, version: 1 }),
  );
  new Function(siteThemeScript)();
  expect(later.dataset.siteTheme).toBe('one-dark');
});
