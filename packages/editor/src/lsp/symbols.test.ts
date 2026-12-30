import { expect, test } from 'bun:test';

import type { DocumentSymbol } from 'vscode-languageserver-protocol';

import { fileSymbolRows, projectSymbolRows } from './symbols';
import type { ProjectSymbol } from './symbols';

const at = (line: number, character: number) => ({ line, character });

const symbol = (
  name: string,
  kind: DocumentSymbol['kind'],
  selection: [number, number, number, number],
  range = selection,
  children?: DocumentSymbol[],
): DocumentSymbol => ({
  name,
  kind,
  range: { start: at(range[0], range[1]), end: at(range[2], range[3]) },
  selectionRange: {
    start: at(selection[0], selection[1]),
    end: at(selection[2], selection[3]),
  },
  children,
});

test('imports and locals stay out of a file’s symbols, along with anything inside a local', () => {
  const rows = fileSymbolRows(
    [
      symbol('imported', 13, [0, 9, 0, 17]),
      symbol(
        'Thing',
        13,
        [1, 6, 1, 11],
        [1, 6, 4, 1],
        [
          symbol('inner', 13, [2, 8, 2, 13], [2, 8, 2, 20], [symbol('deep', 6, [2, 10, 2, 14])]),
          symbol('method', 6, [3, 2, 3, 8]),
        ],
      ),
      symbol(
        'Space',
        3,
        [5, 10, 5, 15],
        [5, 0, 7, 1],
        [symbol('kept', 13, [6, 6, 6, 10], [6, 6, 6, 14])],
      ),
    ],
    'a.ts',
  );

  expect(rows.map(({ text }) => text)).toEqual([
    'variable Thing',
    'method Thing.method',
    'namespace Space',
    'variable Space.kept',
  ]);
});

test('a symbol’s name is what stands out in its row', () => {
  const [row] = fileSymbolRows(
    [
      {
        name: 'run',
        kind: 12,
        range: { start: at(0, 0), end: at(0, 9) },
        selectionRange: { start: at(0, 4), end: at(0, 7) },
      },
    ],
    'a.ts',
  );

  const [from, to] = row?.ranges?.[0] ?? [0, 0];

  expect(row?.text?.slice(from, to)).toBe('run');
});

test('a project search drops what’s outside the directory, and repeats', () => {
  const found = (uri: string, name = 'thing'): ProjectSymbol => ({
    name,
    kind: 12,
    location: { uri, range: { start: at(2, 4), end: at(2, 9) } },
  });

  const rows = projectSymbolRows(
    [
      found('file:///repo/src/a.ts'),
      found('file:///repo/src/a.ts'),
      found('file:///repo-2/src/a.ts'),
      found('file:///etc/passwd'),
    ],
    '/repo',
  );

  expect(rows.map(({ path, line, column }) => [path, line, column])).toEqual([['src/a.ts', 3, 5]]);
});
