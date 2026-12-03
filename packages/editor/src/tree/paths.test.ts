import { expect, it } from 'bun:test';

import {
  directoriesOf,
  filesIn,
  linkedPath,
  movedPath,
  nameOf,
  parentOf,
  plainPath,
} from './paths';

it('finds what a file or directory holds, without its lookalikes', () => {
  const paths = ['src/a.ts', 'src/b/c.ts', 'src-other/d.ts'];

  expect(filesIn(paths, 'src')).toEqual(['src/a.ts', 'src/b/c.ts']);
  expect(filesIn(paths, 'src/a.ts')).toEqual(['src/a.ts']);
  expect(filesIn(paths, 'nothing')).toEqual([]);
});

it('moves a path along with its directory, and leaves others', () => {
  expect(movedPath('src/a.ts', 'src/a.ts', 'lib/a.ts')).toBe('lib/a.ts');
  expect(movedPath('src/b/c.ts', 'src', 'lib/src')).toBe('lib/src/b/c.ts');
  expect(movedPath('src-other/d.ts', 'src', 'lib')).toBe('src-other/d.ts');
});

it('reads the parts of a path', () => {
  expect(parentOf('src/b/c.ts')).toBe('src/b');
  expect(parentOf('c.ts')).toBe('');
  expect(nameOf('src/b/c.ts')).toBe('c.ts');
  expect(plainPath('src/b/')).toBe('src/b');
  expect(directoriesOf(['src/b/c.ts', 'src/a.ts', 'top.ts'])).toEqual(['src', 'src/b']);
});

it('reads a link in a file as another in the project, or nothing if it goes elsewhere', () => {
  expect(linkedPath('docs/guide.md', './setup.md')).toBe('docs/setup.md');
  expect(linkedPath('docs/guide.md', '../README.md#top')).toBe('README.md');
  expect(linkedPath('docs/guide.md', '/src/my%20app.ts')).toBe('src/my app.ts');
  expect(linkedPath('docs/guide.md', '//elsewhere.example/a.md')).toBeUndefined();
  expect(linkedPath('README.md', '../..')).toBeUndefined();
});
