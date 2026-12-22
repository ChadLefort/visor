import { expect, test } from 'bun:test';

import { projectFile, resolveReference } from './file-reference';
import cases from './file-reference.fixtures.json';

const FILES = cases.files.map((path) => ({ path }));

const resolve = (text: string) => resolveReference(cases.directory, FILES, text);

test('a path, or a short name only one file has, opens that file at the line it names', () => {
  for (const { text, file, line } of cases.found) {
    expect(resolve(text)).toEqual({ file, line });
  }
});

test('anything else stays plain code', () => {
  for (const text of cases.plain) {
    expect(resolve(text)).toBeUndefined();
  }
});

test('only treats paths inside the project as project files', () => {
  expect(projectFile('/repo', '/repo/src/a.ts')).toBe('src/a.ts');
  expect(projectFile('/repo/', '/repo/src/a.ts')).toBe('src/a.ts');
  expect(projectFile('/repo', 'src/a.ts')).toBe('src/a.ts');
  expect(projectFile('/repo', './src/a.ts')).toBe('src/a.ts');
  expect(projectFile('/repo', '/other/a.ts')).toBeUndefined();
  expect(projectFile('/repo', '/repository/a.ts')).toBeUndefined();
  expect(projectFile('/repo', '~/a.ts')).toBeUndefined();
  expect(projectFile('/repo', '../a.ts')).toBeUndefined();
  expect(projectFile('/repo', '')).toBeUndefined();
});
