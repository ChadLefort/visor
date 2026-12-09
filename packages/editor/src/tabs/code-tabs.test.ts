import { expect, test } from 'bun:test';

import {
  closeTabs,
  directoryTabs,
  missingTabs,
  moveTab,
  moveTabFiles,
  openTab,
  otherTab,
  tabLabels,
} from './code-tabs';

const opened = (directory: string, ...paths: string[]) => {
  for (const path of paths) openTab(directory, path);

  return directory;
};

const closeTab = (directory: string, path: string) => {
  closeTabs(directory, [path], undefined, () => {});

  return directoryTabs(directory).active;
};

test('opening adds a tab once and shows it', () => {
  const directory = opened('/open', 'a.ts', 'b.ts');

  expect(directoryTabs(directory)).toEqual({
    paths: ['a.ts', 'b.ts'],
    active: 'b.ts',
    previous: 'a.ts',
  });
  openTab(directory, 'a.ts');
  expect(directoryTabs(directory)).toEqual({
    paths: ['a.ts', 'b.ts'],
    active: 'a.ts',
    previous: 'b.ts',
  });
});

test('closing the one showing moves to the tab beside it, or else the one before', () => {
  const directory = opened('/close-showing', 'a', 'b', 'c', 'b');

  expect(closeTab(directory, 'b')).toBe('c');
  expect(directoryTabs(directory).paths).toEqual(['a', 'c']);
  expect(closeTab(directory, 'c')).toBe('a');
  expect(closeTab(directory, 'a')).toBeUndefined();
  expect(directoryTabs(directory)).toEqual({ paths: [], active: undefined, closed: true });
});

test('closing another leaves the one showing', () => {
  const directory = opened('/close-other', 'a', 'b');

  expect(closeTab(directory, 'a')).toBe('b');
  expect(directoryTabs(directory).paths).toEqual(['b']);
});

test('labels name the file, with its directory only when two share a name', () => {
  const labels = tabLabels(['src/a/index.ts', 'src/b/index.ts', 'README.md']);

  expect(labels.get('src/a/index.ts')).toEqual({ name: 'index.ts', folder: 'a' });
  expect(labels.get('README.md')).toEqual({ name: 'README.md', folder: undefined });
});

test('each directory keeps its own tabs', () => {
  openTab('/one', 'a.ts');
  openTab('/two', 'b.ts');

  expect(directoryTabs('/one').paths).toEqual(['a.ts']);
  expect(directoryTabs('/two').active).toBe('b.ts');
  closeTab('/one', 'a.ts');
  closeTab('/two', 'b.ts');
  expect(directoryTabs('/one').paths).toEqual([]);
});

test('a tab is missing once its file is gone from the list, unless it has edits', () => {
  const directory = '/missing';

  openTab(directory, 'gone.ts');
  openTab(directory, 'kept.ts');

  expect(missingTabs(directory, [{ path: 'kept.ts' }], () => false)).toEqual(['gone.ts']);
  expect(missingTabs(directory, [{ path: 'kept.ts' }], (path) => path === 'gone.ts')).toEqual([]);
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
  const directory = opened('/move', 'a', 'b', 'c');

  moveTab(directory, 'b', 1);
  expect(directoryTabs(directory).paths).toEqual(['a', 'c', 'b']);
  moveTab(directory, 'b', 1);
  expect(directoryTabs(directory).paths).toEqual(['a', 'c', 'b']);
  moveTab(directory, 'a', -1);
  expect(directoryTabs(directory).paths).toEqual(['a', 'c', 'b']);
  moveTab(directory, 'a', 1);
  expect(directoryTabs(directory).paths).toEqual(['c', 'a', 'b']);
  moveTab(directory, 'b', -1);
  expect(directoryTabs(directory).paths).toEqual(['c', 'b', 'a']);
});

test('closing the tab it would go back to forgets it', () => {
  const two = opened('/forget', 'a', 'b');

  closeTab(two, 'a');
  expect(directoryTabs(two).previous).toBeUndefined();

  const three = opened('/remember', 'a', 'b', 'c', 'a', 'c');

  closeTab(three, 'b');
  expect(directoryTabs(three).previous).toBe('a');
});

test('keeps a moved file’s tab where it was, along with which is showing', () => {
  const directory = opened('/moved-files', 'a.ts', 'src/b.ts');

  moveTabFiles(directory, (path) => (path.startsWith('src/') ? `lib/${path.slice(4)}` : path));
  expect(directoryTabs(directory)).toEqual({
    paths: ['a.ts', 'lib/b.ts'],
    active: 'lib/b.ts',
    previous: 'a.ts',
  });
});
