import { expect, test } from 'bun:test';

import {
  closeTab,
  folderTabs,
  missingTabs,
  openTab,
  otherTab,
  tabLabels,
  withoutTab,
  withTab,
  withTabMoved,
  withTabsMoved,
} from './code-tabs';

test('opening adds a tab once and shows it', () => {
  const one = withTab({ paths: [] }, 'a.ts');
  const two = withTab(one, 'b.ts');

  expect(two).toEqual({ paths: ['a.ts', 'b.ts'], active: 'b.ts', previous: 'a.ts' });
  expect(withTab(two, 'a.ts')).toEqual({
    paths: ['a.ts', 'b.ts'],
    active: 'a.ts',
    previous: 'b.ts',
  });
});

test('closing the one showing moves to the tab beside it, or else the one before', () => {
  const tabs = { paths: ['a', 'b', 'c'], active: 'b' };

  expect(withoutTab(tabs, 'b')).toEqual({ paths: ['a', 'c'], active: 'c' });
  expect(withoutTab({ ...tabs, active: 'c' }, 'c')).toEqual({ paths: ['a', 'b'], active: 'b' });
  expect(withoutTab({ paths: ['a'], active: 'a' }, 'a')).toEqual({
    paths: [],
    active: undefined,
    closed: true,
  });
});

test('closing another leaves the one showing', () => {
  expect(withoutTab({ paths: ['a', 'b'], active: 'b' }, 'a')).toEqual({
    paths: ['b'],
    active: 'b',
  });
});

test('labels name the file, with its folder only when two share a name', () => {
  const labels = tabLabels(['src/a/index.ts', 'src/b/index.ts', 'README.md']);

  expect(labels.get('src/a/index.ts')).toEqual({ name: 'index.ts', folder: 'a' });
  expect(labels.get('README.md')).toEqual({ name: 'README.md', folder: undefined });
});

test('each folder keeps its own tabs', () => {
  openTab('/one', 'a.ts');
  openTab('/two', 'b.ts');

  expect(folderTabs('/one').paths).toEqual(['a.ts']);
  expect(folderTabs('/two').active).toBe('b.ts');
  closeTab('/one', 'a.ts');
  closeTab('/two', 'b.ts');
  expect(folderTabs('/one').paths).toEqual([]);
});

test('a tab is missing once its file is gone, unless it has edits or is newer than the list', () => {
  const folder = '/missing';
  const clean = () => false;

  openTab(folder, 'gone.ts');
  openTab(folder, 'kept.ts');

  const later = Date.now() + 1000;

  expect(missingTabs(folder, [{ path: 'kept.ts' }], later, clean)).toEqual(['gone.ts']);
  expect(missingTabs(folder, [{ path: 'kept.ts' }], later, (path) => path === 'gone.ts')).toEqual(
    [],
  );
  expect(missingTabs(folder, [{ path: 'kept.ts' }], Date.now() - 1000, clean)).toEqual([]);
});

test('the other tab is the last one showing, or else the one beside this', () => {
  const tabs = { paths: ['a', 'b', 'c'], active: 'c' };

  expect(otherTab({ ...tabs, previous: 'a' }, 'c')).toBe('a');
  expect(otherTab(tabs, 'b')).toBe('c');
  expect(otherTab(tabs, 'c')).toBe('b');
  expect(otherTab({ ...tabs, previous: 'gone' }, 'a')).toBe('b');
  expect(otherTab({ paths: ['a'] }, 'a')).toBeUndefined();
});

test('moving a tab stops at either end', () => {
  const tabs = { paths: ['a', 'b', 'c'], active: 'b' };

  expect(withTabMoved(tabs, 'b', 1).paths).toEqual(['a', 'c', 'b']);
  expect(withTabMoved(tabs, 'b', -1).paths).toEqual(['b', 'a', 'c']);
  expect(withTabMoved(tabs, 'c', 1).paths).toEqual(['a', 'b', 'c']);
  expect(withTabMoved(tabs, 'a', -1).paths).toEqual(['a', 'b', 'c']);
});

test('closing the tab it would go back to forgets it', () => {
  expect(
    withoutTab({ paths: ['a', 'b'], active: 'b', previous: 'a' }, 'a').previous,
  ).toBeUndefined();
  expect(withoutTab({ paths: ['a', 'b', 'c'], active: 'c', previous: 'a' }, 'b').previous).toBe(
    'a',
  );
});

test('keeps a moved file’s tab where it was, along with which is showing', () => {
  const moved = (path: string) => (path.startsWith('src/') ? `lib/${path.slice(4)}` : path);

  expect(
    withTabsMoved({ paths: ['a.ts', 'src/b.ts'], active: 'src/b.ts', previous: 'a.ts' }, moved),
  ).toEqual({ paths: ['a.ts', 'lib/b.ts'], active: 'lib/b.ts', previous: 'a.ts' });
});
