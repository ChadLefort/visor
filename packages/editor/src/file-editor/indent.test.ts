import { expect, test } from 'bun:test';

import { chooseIndent } from './indent';

const indentOf = (text: string, path = 'src/file.txt') => chooseIndent(text, path);

test('spaces take the width most lines step in by', () => {
  expect(indentOf('a {\n    b {\n        c;\n    }\n}\n')).toEqual({ unit: '    ', tabSize: 4 });
  expect(indentOf('a:\n  b:\n    c: 1\n  d: 2\n')).toEqual({ unit: '  ', tabSize: 2 });
  expect(indentOf('a:\n   b:\n      c: 1\n')).toEqual({ unit: '   ', tabSize: 3 });
});

test('a few lines lined up by hand don’t outvote the rest', () => {
  const lined = 'call(first,\n                 second);\n';
  const text = `${lined}if (a) {\n  b;\n}\nif (c) {\n  d;\n}\nif (e) {\n  f;\n}\n`;

  expect(indentOf(text).unit).toBe('  ');
  expect(indentOf('a\n    b\nc\n  d\n').unit).toBe('  ');
});

test('tabs win when most indented lines start with one', () => {
  expect(indentOf('func a() {\n\tb()\n\tif c {\n\t\td()\n\t}\n}\n')).toEqual({
    unit: '\t',
    tabSize: 4,
  });
  expect(indentOf('a\n\tb\n\tc\n\td\n  e\n').unit).toBe('\t');
  expect(indentOf('a\n  b\n  c\n  d\n\te\n').unit).toBe('  ');
});

test('a block comment’s stars and Windows line endings don’t count', () => {
  expect(indentOf('/**\n * One.\n * Two.\n */\nfoo\n').unit).toBe('  ');
  expect(indentOf('/**\n * One.\n */\nif (a) {\n    b;\n}\n').unit).toBe('    ');
  expect(indentOf('a\r\n    b\r\n\r\n    c\r\n').unit).toBe('    ');
});

test('a new or flat file goes by its language', () => {
  expect(indentOf('')).toEqual({ unit: '  ', tabSize: 2 });
  expect(indentOf('no indents\nhere\n').unit).toBe('  ');
  expect(indentOf('', 'src/app.py').unit).toBe('    ');
  expect(indentOf('', 'src/lib.rs').unit).toBe('    ');
  expect(indentOf('', 'cmd/main.go').unit).toBe('\t');
  expect(indentOf('', 'Makefile').unit).toBe('\t');
  expect(indentOf('', 'build/rules.mk').unit).toBe('\t');
  expect(indentOf('', 'docs/makefile.md').unit).toBe('  ');
});

test('what’s in the file beats what its language usually does', () => {
  expect(indentOf('def a():\n  b()\n', 'src/app.py').unit).toBe('  ');
  expect(indentOf('a\n    b\n', 'main.go').unit).toBe('    ');
});

test('.editorconfig goes first, then the text, then the language, then the defaults', () => {
  const tabbed = 'a\n\tb\n\tc\n';
  const spaced = 'a\n    b\n';

  // A file that disagrees still gets what the project asks for.
  expect(chooseIndent(spaced, 'a.ts', { editorConfig: { tabs: false, width: 2 } })).toEqual({
    unit: '  ',
    tabSize: 2,
  });
  expect(chooseIndent(spaced, 'a.ts', { editorConfig: { tabs: true, tabWidth: 8 } })).toEqual({
    unit: '\t',
    tabSize: 8,
  });
  // Only what it says: a size alone leaves the file's tabs, and a style alone the file's width.
  expect(chooseIndent(tabbed, 'a.ts', { editorConfig: { width: 3 } })).toEqual({
    unit: '\t',
    tabSize: 3,
  });
  expect(chooseIndent(spaced, 'a.ts', { editorConfig: { tabs: false } }).unit).toBe('    ');

  // The file's text beats the language's setting, which only speaks where the file doesn't.
  expect(chooseIndent(spaced, 'a.ts', { language: { tabs: true, width: 8 } })).toEqual({
    unit: '    ',
    tabSize: 4,
  });
  expect(chooseIndent('flat\n', 'a.ts', { language: { tabs: true, width: 8 } })).toEqual({
    unit: '\t',
    tabSize: 8,
  });
  expect(chooseIndent('flat\n', 'a.ts', { language: { width: 6 } }).unit).toBe('      ');
  expect(chooseIndent('flat\n', 'a.py', { language: { tabs: false } }).unit).toBe('    ');

  // The defaults are last, and a language's setting beats them too.
  expect(chooseIndent('flat\n', 'main.go').unit).toBe('\t');
  expect(chooseIndent('flat\n', 'main.go', { language: { tabs: false, width: 3 } }).unit).toBe(
    '   ',
  );
});
