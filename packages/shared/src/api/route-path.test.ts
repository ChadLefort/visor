import { expect, test } from 'bun:test';

import { filledRoute, withQuery } from './route-path';

test('fills a route with escaped parts', () => {
  expect(filledRoute('/api/planning/:key', { key: 'a/b c' })).toBe('/api/planning/a%2Fb%20c');
});

test('leaves out what a query does not say', () => {
  expect(withQuery('/api/councils', { project: undefined })).toBe('/api/councils');
  expect(withQuery('/api/councils', { project: '/work/a b' })).toBe(
    `/api/councils?${new URLSearchParams({ project: '/work/a b' })}`,
  );
});
