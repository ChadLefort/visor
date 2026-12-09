import { expect, test } from 'bun:test';

import { Text } from '@codemirror/state';

import { toDiagnostics } from './diagnostics';
import { describeLocation, errorToward } from './file-editor-lsp';
import { lspLanguage, lspServerOf } from './language';
import { fileUri, relativePath } from './uri';

const DOC = Text.of(['one', 'two two', 'three']);

const at = (line: number, character: number) => ({ line, character });

test('a server’s positions become offsets, without guessing its source', () => {
  const [diagnostic] = toDiagnostics(DOC, [
    { range: { start: at(1, 4), end: at(1, 7) }, severity: 1, code: 2322, message: 'Nope.' },
  ]);

  expect(DOC.sliceString(diagnostic?.from ?? 0, diagnostic?.to ?? 0)).toBe('two');
  expect(diagnostic?.severity).toBe('error');
  expect(diagnostic?.message).toBe('2322: Nope.');
});

test('positions behind an edit are held to the document', () => {
  const [past] = toDiagnostics(DOC, [{ range: { start: at(9, 0), end: at(9, 4) }, message: 'x' }]);
  const [wide] = toDiagnostics(DOC, [{ range: { start: at(0, 9), end: at(0, 99) }, message: 'x' }]);

  expect(past).toMatchObject({ from: DOC.length, to: DOC.length });
  expect(wide).toMatchObject({ from: 3, to: 3 });
});

test('severity follows the server’s, and defaults to an error', () => {
  const severities = [2, 3, 4, undefined].map(
    (severity) =>
      toDiagnostics(DOC, [{ range: { start: at(0, 0), end: at(0, 1) }, severity, message: 'x' }])[0]
        ?.severity,
  );

  expect(severities).toEqual(['warning', 'info', 'hint', 'error']);
});

test('a file’s name decides the language and the server it asks for, and nothing else', () => {
  expect(lspLanguage('src/app.ts')).toBe('typescript');
  expect(lspLanguage('App.tsx')).toBe('typescriptreact');
  expect(lspLanguage('a.mjs')).toBe('javascript');
  expect(lspServerOf('App.tsx')).toBe('typescript');
  expect(lspServerOf('a.mjs')).toBe('typescript');
  expect(lspServerOf('src/main.rs')).toBe('rust');
  expect(lspServerOf('app.py')).toBe('python');
  expect(lspServerOf('main.go')).toBe('go');
  expect(lspServerOf('a.scss')).toBe('css');
  expect(lspServerOf('index.htm')).toBe('html');
  expect(lspLanguage('package.json')).toBe('json');
  expect(lspLanguage('packages/a/tsconfig.base.json')).toBe('jsonc');
  expect(lspServerOf('tsconfig.json')).toBe('json');
  expect(lspServerOf('README.md')).toBeUndefined();
  expect(lspLanguage('README.md')).toBeUndefined();
  expect(lspLanguage('Makefile')).toBeUndefined();
  expect(lspLanguage('a.constructor')).toBeUndefined();
});

test('paths are read back relative to the directory, with spaces', () => {
  const uri = fileUri('/my repo', 'src/a b.ts');

  expect(uri).toBe('file:///my%20repo/src/a%20b.ts');
  expect(relativePath('/my repo', uri)).toBe('src/a b.ts');
  expect(relativePath('/other', uri)).toBeUndefined();
  expect(relativePath('/my repo-2', uri)).toBeUndefined();
});

test('a # or ? in a path stays part of it', () => {
  const uri = fileUri('/work/C#', 'a?b#c.ts');

  expect(uri).toBe('file:///work/C%23/a%3Fb%23c.ts');
  expect(relativePath('/work/C#', uri)).toBe('a?b#c.ts');
});

test('a server’s own escaping still matches the directory', () => {
  expect(relativePath('/repo', 'file:///repo/src/%40types/a.ts')).toBe('src/@types/a.ts');
});

test('things outside the project are named briefly', () => {
  expect(describeLocation('file:///repo/node_modules/%40scope/pkg/index.d.ts')).toBe(
    'node_modules/@scope/pkg/index.d.ts',
  );
  expect(
    describeLocation(
      'file:///pi/node_modules/%40typescript/typescript-darwin-arm64/lib/lib.es5.d.ts',
    ),
  ).toBe("TypeScript's lib.es5.d.ts");
  expect(describeLocation('file:///elsewhere/a.ts')).toBe('/elsewhere/a.ts');
});

test('moving between errors goes around the file', () => {
  const errors = [{ from: 5 }, { from: 20 }, { from: 40 }];

  expect(errorToward(errors, 0, 'next')?.from).toBe(5);
  expect(errorToward(errors, 5, 'next')?.from).toBe(20);
  expect(errorToward(errors, 40, 'next')?.from).toBe(5);
  expect(errorToward(errors, 20, 'previous')?.from).toBe(5);
  expect(errorToward(errors, 5, 'previous')?.from).toBe(40);
  expect(errorToward([], 5, 'next')).toBeUndefined();
});
