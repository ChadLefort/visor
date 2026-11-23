import { expect, test } from 'bun:test';

import { middleOut, rowPills } from './pill-row';

test('HEAD comes first, then local branches before remote ones, then tags, two at most', () => {
  const { shown, rest } = rowPills([
    { kind: 'tag', name: 'v2.4.0' },
    { kind: 'remote', name: 'origin/main' },
    { kind: 'branch', name: 'main' },
    { kind: 'head', name: 'HEAD' },
  ]);

  expect(shown.map(({ name }) => name)).toEqual(['HEAD', 'main']);
  expect(rest.map(({ name }) => name)).toEqual(['origin/main', 'v2.4.0']);
});

test('a long name keeps its start and its end, at the length asked for', () => {
  const name = 'origin/TEST-431-add-greeting-banner';
  const cut = middleOut(name, 20);
  const [start = '', end = ''] = cut.split('…');

  expect(cut).toHaveLength(20);
  expect([start, end]).toEqual(['origin/TES', 'ng-banner']);
  expect(name.startsWith(start) && name.endsWith(end)).toBe(true);
  expect(middleOut('main')).toBe('main');
});
