import { expect, test } from 'bun:test';

import { isRedirect } from '@tanstack/react-router';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { rememberSearch, restoredSearch } from './remembered-search';

const caught = (run: () => void) => {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
};

test('coming back to a list with none of its filters brings the last ones back', () => {
  const jira = rememberSearch(
    '/jira',
    searchSchema({ people: param(z.array(z.string())), q: param(z.string()) }),
  );

  jira({ search: {}, cause: 'enter' });
  jira({ search: { people: ['owner', ''], q: 'login', sidebar: 'collapsed' }, cause: 'stay' });

  const back = caught(() => jira({ search: { sidebar: 'collapsed' }, cause: 'enter' }));

  expect(isRedirect(back)).toBe(true);
  expect(back).toMatchObject({ options: { to: '/jira', replace: true } });

  const search = (back as { options: { search: (previous: object) => object } }).options.search;

  // The workspace's own params stay as they were.
  expect(search({ sidebar: 'collapsed' })).toEqual({
    sidebar: 'collapsed',
    people: ['owner', ''],
    q: 'login',
  });
});

test('clearing filters on the page sticks, and arriving with filters keeps them', () => {
  const github = rememberSearch('/github', searchSchema({ show: param(z.string()) }));

  github({ search: { show: 'ready' }, cause: 'stay' });
  github({ search: {}, cause: 'stay' });
  expect(caught(() => github({ search: {}, cause: 'enter' }))).toBeUndefined();

  github({ search: { show: 'draft' }, cause: 'stay' });
  expect(caught(() => github({ search: { show: 'ready' }, cause: 'enter' }))).toBeUndefined();
  // A preload neither restores nor remembers.
  expect(caught(() => github({ search: {}, cause: 'preload' }))).toBeUndefined();

  const back = caught(() => github({ search: {}, cause: 'enter' }));

  expect(
    (back as { options: { search: (previous: object) => object } }).options.search({}),
  ).toEqual({ show: 'ready' });
});

test('a page with params keeps one choice for all of them under its pattern', () => {
  const schema = searchSchema({ range: param(z.string()) });

  expect(restoredSearch('/servers/$id', schema, { search: { range: '24h' }, cause: 'stay' })).toBe(
    undefined,
  );
  // Any server entered without a range gets that one back; one entered with its own keeps it.
  expect(restoredSearch('/servers/$id', schema, { search: {}, cause: 'enter' })).toEqual({
    range: '24h',
  });
  expect(
    restoredSearch('/servers/$id', schema, { search: { range: '1w' }, cause: 'enter' }),
  ).toBeUndefined();
});
