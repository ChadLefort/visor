import { expect, test } from 'bun:test';

import { isRedirect } from '@tanstack/react-router';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { rememberSearch } from './remembered-search';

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
  expect(caught(() => github({ search: {}, cause: 'preload' }))).toBeUndefined();

  const back = caught(() => github({ search: {}, cause: 'enter' }));

  expect(
    (back as { options: { search: (previous: object) => object } }).options.search({}),
  ).toEqual({ show: 'ready' });
});

test('a page with params keeps one choice for all of them under its pattern', () => {
  const server = rememberSearch('/servers/$id', searchSchema({ range: param(z.string()) }));

  server({ search: { range: '24h' }, cause: 'stay' }, { id: 'tower' });

  const back = caught(() => server({ search: {}, cause: 'enter' }, { id: 'cake' }));

  expect(back).toMatchObject({ options: { to: '/servers/$id', params: { id: 'cake' } } });
  expect(
    (back as { options: { search: (previous: object) => object } }).options.search({}),
  ).toEqual({ range: '24h' });
  expect(
    caught(() => server({ search: { range: '1w' }, cause: 'enter' }, { id: 'cake' })),
  ).toBeUndefined();
});
