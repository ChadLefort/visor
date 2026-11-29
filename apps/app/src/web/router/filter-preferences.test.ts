import { expect, it } from 'bun:test';

import { isRedirect } from '@tanstack/react-router';
import { memoryStorage } from '@visor/testing/memory-storage.fixture';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { filters, readFilterPreferences, writeFilterPreferences } from './filter-preferences';
import { rememberSearch } from './remembered-search';

const items = memoryStorage();
const page = globalThis as { localStorage?: unknown };

it('persists actual page filters without saving transient queries or unrelated layout', () => {
  const remember = rememberSearch(
    '/bot',
    searchSchema({ show: listParam(z.string()), q: param(z.string()) }),
  );

  remember({
    search: { show: ['enabled', 'script'], q: 'private search', sidebar: 'collapsed' },
    cause: 'stay',
  });
  expect(readFilterPreferences('/bot', ['show', 'q', 'sidebar'])).toEqual({
    show: ['enabled', 'script'],
  });
  remember({ search: { q: 'private search' }, cause: 'stay' });
  expect(readFilterPreferences('/bot', ['show'])).toEqual({});
});

it('restores stored filters through the route validator before navigation', () => {
  writeFilterPreferences('/calendar', {
    show: ['working', 'removed', 'done'],
    q: 'must not restore',
    unknown: 'ignored',
  });

  const enter = rememberSearch(
    '/calendar',
    searchSchema({ show: listParam(z.enum(['working', 'done'])) }),
  );

  try {
    enter({ search: { sidebar: 'collapsed' }, cause: 'enter' });
    throw new Error('Expected a filter restore redirect.');
  } catch (error) {
    expect(isRedirect(error)).toBe(true);

    if (!isRedirect(error) || typeof error.options.search !== 'function') throw error;

    const search: unknown = error.options.search({ sidebar: 'collapsed' });

    expect(search).toEqual({
      sidebar: 'collapsed',
      show: ['working', 'done'],
    });
  }
});

it('validates saved shapes, ignores unknown keys, and keeps a choice for the page without storage', async () => {
  items.set(
    'visor:router:filters',
    JSON.stringify({
      state: {
        lists: {
          fixture: {
            show: [],
            status: Array.from({ length: 51 }, () => 'In Progress'),
            people: [4],
            tab: true,
            extra: 'ignored',
            q: 'x'.repeat(201),
          },
        },
      },
      version: 1,
    }),
  );
  await filters.rehydrate();
  expect(readFilterPreferences('fixture', ['show', 'status', 'people', 'tab', 'q'])).toEqual({});
  // A single choice saved before filters took several still loads.
  writeFilterPreferences('fixture', { show: 'removed-filter', people: ['', 'account:12'] });
  expect(readFilterPreferences('fixture', ['show', 'people'])).toEqual({
    show: 'removed-filter',
    people: ['', 'account:12'],
  });
  delete page.localStorage;
  expect(() => writeFilterPreferences('fixture', { show: 'working' })).not.toThrow();
  expect(readFilterPreferences('fixture', ['show'])).toEqual({ show: 'working' });
});
