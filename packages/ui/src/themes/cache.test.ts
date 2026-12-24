import { afterEach, expect, it } from 'bun:test';

import { memoryStorage } from '@visor/testing/memory-storage.fixture';

import { onThemePainted, paintTheme, themeCache, themeScript } from './cache';

memoryStorage();

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'document');
  Reflect.deleteProperty(globalThis, 'CSSStyleSheet');
});

const page = () => {
  const replaced: string[] = [];

  const document = {
    adoptedStyleSheets: [] as unknown[],
    documentElement: { dataset: {} as Record<string, string> },
  };

  const window: Window = Object.create(null);

  Object.assign(globalThis, {
    window,
    document,
    CSSStyleSheet: class {
      replaceSync(css: string) {
        replaced.push(css);
      }
    },
  });

  return { replaced, document, window };
};

it('paints the theme drawn last before anything loads', () => {
  themeCache.setState({ css: ':root{--bg-solid:#fff}', syntax: 'github-light', scheme: 'light' });

  const { replaced, document, window } = page();

  new Function(themeScript())();

  expect(replaced).toEqual([':root{--bg-solid:#fff}']);
  expect(document.adoptedStyleSheets).toHaveLength(1);
  expect(window.__visorThemeSheet).toBe(document.adoptedStyleSheets[0] as CSSStyleSheet);
});

it('paints what the page gives it until a theme was drawn here', () => {
  themeCache.clear();

  const { replaced } = page();

  new Function(themeScript(':root{--bg-solid:#eee}'))();

  expect(replaced).toEqual([':root{--bg-solid:#eee}']);
});

it.each([
  [true, { dots: '' }],
  [false, {}],
  [undefined, {}],
])('has the dots in the first paint only once they are known to be on (%p)', (dots, dataset) => {
  themeCache.setState({ dots });

  const { document } = page();

  new Function(themeScript())();

  expect(document.documentElement.dataset).toEqual(dataset);
});

it('keeps the sheet it already drew when the router runs the script again', () => {
  themeCache.setState({ css: ':root{--bg-solid:#fff}' });

  const { document, window } = page();

  new Function(themeScript())();
  new Function(themeScript())();

  expect(document.adoptedStyleSheets).toHaveLength(1);
  expect(window.__visorThemeSheet).toBe(document.adoptedStyleSheets[0] as CSSStyleSheet);
});

it('tells what is drawn in the theme to draw again, once the new colors are in', () => {
  const { replaced } = page();
  const seen: (string | undefined)[] = [];
  const stop = onThemePainted(() => seen.push(replaced.at(-1)));

  paintTheme(':root{--accent:#111111}');
  stop();
  paintTheme(':root{--accent:#222222}');

  expect(seen).toEqual([':root{--accent:#111111}']);
});
