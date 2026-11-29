import { expect, test } from 'bun:test';

import { projectFile, resolveReference } from './file-reference';

const FILES = [
  { path: 'src/app.ts' },
  { path: 'src/pricing.ts' },
  { path: 'test/pricing.ts' },
  { path: 'src/web/App.tsx' },
  { path: 'Makefile' },
];

const resolve = (text: string) => resolveReference('/repo', FILES, text);

test('a path opens that file, at the line it names', () => {
  expect(resolve('src/app.ts')).toEqual({ file: 'src/app.ts', line: undefined });
  expect(resolve('src/app.ts:12')).toEqual({ file: 'src/app.ts', line: 12 });
  expect(resolve('src/app.ts:4-6')).toEqual({ file: 'src/app.ts', line: 4 });
  expect(resolve('src/app.ts:4:2')).toEqual({ file: 'src/app.ts', line: 4 });
  expect(resolve('./src/app.ts:3')).toEqual({ file: 'src/app.ts', line: 3 });
  expect(resolve('/repo/src/app.ts:3')).toEqual({ file: 'src/app.ts', line: 3 });
});

test('a short name works when only one file has it', () => {
  expect(resolve('App.tsx:9')).toEqual({ file: 'src/web/App.tsx', line: 9 });
  expect(resolve('web/App.tsx')).toEqual({ file: 'src/web/App.tsx', line: undefined });
  expect(resolve('pricing.ts:1')).toBeUndefined();
  expect(resolve('src/pricing.ts:1')).toEqual({ file: 'src/pricing.ts', line: 1 });
});

test('anything else stays plain code', () => {
  for (const text of [
    'missing.ts:1',
    '../outside.ts',
    '/etc/passwd',
    '1.2.3',
    'https://example.com/app.ts',
    'const a = 1',
    'npm run build',
    'app',
  ]) {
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
