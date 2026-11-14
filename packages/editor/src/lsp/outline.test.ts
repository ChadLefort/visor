import { expect, it } from 'bun:test';

import { Text } from '@codemirror/state';

import { symbolTree } from './outline';
import type { DocumentSymbol } from './symbols';

const FUNCTION = 12;
const VARIABLE = 13;
const PROPERTY = 7;
const CLASS = 5;

// A symbol found by its text, as the server reports it: the range from its name to the end of what
// it declares, unless it's told otherwise.
const inDoc = (lines: string[]) => {
  const doc = Text.of(lines);

  const at = (offset: number) => {
    const line = doc.lineAt(offset);

    return { line: line.number - 1, character: offset - line.from };
  };

  const symbol = (
    kind: number,
    name: string,
    declares = name,
    children: DocumentSymbol[] = [],
  ): DocumentSymbol => {
    const from = doc.toString().indexOf(declares);
    const nameFrom = from + declares.indexOf(name);

    return {
      name,
      kind,
      range: { start: at(from), end: at(from + declares.length) },
      selectionRange: { start: at(nameFrom), end: at(nameFrom + name.length) },
      children,
    };
  };

  return { doc, symbol };
};

const names = (nodes: ReturnType<typeof symbolTree>): unknown[] =>
  nodes.map(({ name, kind, children }) =>
    children.length ? [name, kind, names(children)] : [name, kind],
  );

it('leaves out imports, even with `type` or `as` in them', () => {
  const { doc, symbol } = inDoc(["import { a, type B, c as d } from './x';"]);

  expect(
    symbolTree(doc, [
      symbol(VARIABLE, 'a'),
      symbol(VARIABLE, 'B', 'type B'),
      symbol(VARIABLE, 'd', 'c as d'),
    ]),
  ).toEqual([]);
});

it('shows a function kept in a variable as a function, however it’s written', () => {
  const written = [
    'const a = () => 1;',
    'const b = async (x: number) => x;',
    'const c: Run = ({ d }) => d;',
    'const e = <T,>(f: T): T => f;',
    'const g = h => h;',
    'const i = function () {};',
  ];

  const { doc, symbol } = inDoc(written);
  const of = (text: string) => symbol(VARIABLE, text.split(/[ :]/)[1] ?? '', text.slice(6));

  expect(symbolTree(doc, written.map(of)).map(({ kind }) => kind)).toEqual(
    written.map(() => FUNCTION),
  );
});

it('isn’t fooled by a function’s type', () => {
  const { doc, symbol } = inDoc(['let handlers: ((message: string) => void)[] = [];']);

  expect(
    symbolTree(doc, [
      symbol(VARIABLE, 'handlers', 'handlers: ((message: string) => void)[] = []'),
    ])[0]?.kind,
  ).toBe(VARIABLE);
});

it('keeps other variables as variables, and only at the top', () => {
  const lines = ['const count = 1;', 'const sum = total(1);', 'const pick = list.map(x);'];
  const { doc, symbol } = inDoc(lines);

  expect(
    names(
      symbolTree(doc, [
        symbol(VARIABLE, 'count', 'count = 1'),
        symbol(VARIABLE, 'sum', 'sum = total(1)'),
        symbol(FUNCTION, 'pick', 'pick = list.map(x)', [symbol(VARIABLE, 'x', 'x)')]),
      ]),
    ),
  ).toEqual([
    ['count', VARIABLE],
    ['sum', VARIABLE],
    ['pick', FUNCTION],
  ]);
});

it('drops keys of an object made inside a function, unless they’re functions', () => {
  const { doc, symbol } = inDoc(['function run() {', '  return { key: 1, go: () => 2 };', '}']);

  const tree = symbolTree(doc, [
    symbol(FUNCTION, 'run', 'run() {\n  return { key: 1, go: () => 2 };\n}', [
      symbol(PROPERTY, 'key', 'key: 1'),
      symbol(PROPERTY, 'go', 'go: () => 2'),
    ]),
  ]);

  expect(names(tree)).toEqual([['run', FUNCTION, [['go', FUNCTION]]]]);
});

it('keeps a class’s properties', () => {
  const { doc, symbol } = inDoc(['class Box {', '  size = 1;', '}']);

  const tree = symbolTree(doc, [
    symbol(CLASS, 'Box', 'Box {\n  size = 1;\n}', [symbol(PROPERTY, 'size', 'size = 1')]),
  ]);

  expect(names(tree)).toEqual([['Box', CLASS, [['size', PROPERTY]]]]);
});

it('counts the indent and `export const` as inside what they start', () => {
  const { doc, symbol } = inDoc(['export const run = () => 1;', '  grow = 2;']);

  const [run, grow] = symbolTree(doc, [
    symbol(VARIABLE, 'run', 'run = () => 1'),
    symbol(PROPERTY, 'grow', 'grow = 2'),
  ]);

  expect(run?.from).toBe(0);
  expect(run?.column).toBe(14);
  expect(grow?.from).toBe(doc.line(2).from);
});

it('keeps a symbol’s id as lines come and go, with same-named ones told apart', () => {
  const ids = (text: string[]) => {
    const { doc, symbol } = inDoc(text);

    return symbolTree(doc, [symbol(CLASS, 'A'), symbol(CLASS, 'B')]).map(({ id }) => id);
  };

  expect(ids(['', '', 'A', 'B'])).toEqual(ids(['A', 'B']));

  const { doc, symbol } = inDoc(['class A { go() {} go() {} }']);
  const go = symbol(6, 'go', 'go() {}');

  const [parent] = symbolTree(doc, [symbol(CLASS, 'A', 'A { go() {} go() {} }', [go, go])]);
  const [first, second] = parent?.children ?? [];

  expect(first?.id).not.toBe(second?.id);
});
