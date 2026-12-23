import { expect, test } from 'bun:test';

import { newTabPage, newTabReturn } from './new-tab';
import {
  favoritesOf,
  FavoritesSchema,
  MAX_FAVORITES,
  newTabSectionsOf,
  NewTabSectionsSchema,
  toggledFavorite,
} from './new-tab-choices';
import cases from './new-tab.fixtures.json';
import { searchEngineOf } from './search-engine';

test.each(cases.sections)('$name', ({ saved, sections }) => {
  expect(newTabSectionsOf(saved)).toEqual<object | null>(sections);
  expect(NewTabSectionsSchema.safeParse(sections).success).toBe(true);
});

test.each(cases.favorites)('$name', ({ saved, favorites }) => {
  expect(favoritesOf(saved)).toEqual<object | null>(favorites);
  expect(FavoritesSchema.safeParse(favorites).success).toBe(true);
});

test.each(cases.toggles)('$name', ({ favorites, page, result }) => {
  expect(toggledFavorite(favorites, page) ?? null).toEqual<object | null>(result);
});

test('full favorites take no more, and still let one go', () => {
  const full = Array.from({ length: MAX_FAVORITES }, (_, at) => ({
    url: `https://aperture.test/${at}`,
    title: `Chamber ${at}`,
  }));

  expect(toggledFavorite(full, { url: 'https://aperture.test/new', title: 'New' })).toBeUndefined();
  expect(toggledFavorite(full, { url: 'https://aperture.test/3', title: '' })).toHaveLength(
    MAX_FAVORITES - 1,
  );
});

test.each(cases.pages)('$name', ({ sections, query, sites, without, page }) => {
  const content = { ...cases.content, ...(sites ? { sites } : {}) };
  const { sites: listed, ...rest } = content;

  expect(
    newTabPage({
      ...rest,
      ...(without ? {} : { sites: listed }),
      sections: newTabSectionsOf(sections),
      query,
    }),
  ).toEqual<object | null>(page);
});

test.each(cases.returns)('$name', ({ query, first, engine, result }) => {
  expect(newTabReturn(query, first, searchEngineOf(engine)) ?? null).toEqual<object | null>(result);
});
