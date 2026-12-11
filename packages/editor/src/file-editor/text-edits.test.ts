import { expect, test } from 'bun:test';

import { EditorState, Text } from '@codemirror/state';
import { applyCodeEdits } from '@visor/shared/code/code';

import { lineChanges } from './line-changes';
import { codeEditsFor } from './text-edits';
import type { TextEdit } from './text-edits';

const at = (line: number, character: number) => ({ line, character });

const applyTextEdits = (text: string, edits: readonly TextEdit[]) =>
  applyCodeEdits(text, codeEditsFor(text, edits));

const edit = (from: [number, number], to: [number, number], newText: string) => ({
  range: { start: at(...from), end: at(...to) },
  newText,
});

test('edits land where the server says, whatever order they come in', () => {
  const text = 'const one = 1;\nconsole.log(one);\n';

  expect(applyTextEdits(text, [edit([0, 6], [0, 9], 'two'), edit([1, 12], [1, 15], 'two')])).toBe(
    'const two = 1;\nconsole.log(two);\n',
  );
  expect(applyTextEdits(text, [edit([1, 12], [1, 15], 'two'), edit([0, 6], [0, 9], 'two')])).toBe(
    'const two = 1;\nconsole.log(two);\n',
  );
});

test('edits at the same place stay in the order they came', () => {
  expect(applyTextEdits('x', [edit([0, 0], [0, 0], 'a'), edit([0, 0], [0, 0], 'b')])).toBe('abx');
});

test('a CRLF file keeps its endings, in what’s added too', () => {
  expect(applyTextEdits('one\r\ntwo\r\n', [edit([1, 0], [1, 3], 'a\nb')])).toBe(
    'one\r\na\r\nb\r\n',
  );
});

const apply = (before: string, after: string) => {
  const state = EditorState.create({ doc: before });
  const changes = state.changes(lineChanges(state.doc, Text.of(after.split('\n'))));

  return { result: changes.apply(state.doc).toString(), changes };
};

const CASES: [string, string, string][] = [
  ['a line changes', 'a\nb\nc', 'a\nB\nc'],
  ['a line is added', 'a\nc', 'a\nb\nc'],
  ['a line is removed', 'a\nb\nc', 'a\nc'],
  ['the first line changes', 'a\nb', 'A\nb'],
  ['the last line changes', 'a\nb', 'a\nB'],
  ['lines are added at the end', 'a', 'a\nb\nc'],
  ['lines are removed from the end', 'a\nb\nc', 'a'],
  ['lines are added at the start', 'b', 'a\nb'],
  ['a trailing line is added', 'a', 'a\n'],
  ['a trailing line is removed', 'a\n', 'a'],
  ['nothing stays', 'a\nb', 'c\nd\ne'],
  ['several places change', 'a\nb\nc\nd\ne', 'a\nB\nc\nD\ne\nf'],
  ['it starts empty', '', 'a\nb'],
  ['it ends empty', 'a\nb', ''],
];

for (const [name, before, after] of CASES) {
  test(`gets from one to the other when ${name}`, () => {
    expect(apply(before, after).result).toBe(after);
  });
}

test('the cursor stays with its code when lines change above it', () => {
  const before = 'import b;\nimport a;\n\nconst x = 1;';
  const after = 'import a;\nimport b;\n\nconst x = 1;';
  const { changes } = apply(before, after);

  expect(changes.mapPos(before.indexOf('x'))).toBe(after.indexOf('x'));
});

test('changes far apart in a big file stay apart, so the cursor between them stays put', () => {
  const before = Array.from({ length: 20_000 }, (_, index) => `line ${index}`);
  const after = before.with(10, 'changed').with(19_990, 'changed too').join('\n');
  const { result, changes } = apply(before.join('\n'), after);
  const cursor = before.join('\n').indexOf('line 10000');

  expect(result).toBe(after);
  expect(changes.mapPos(cursor)).toBe(after.indexOf('line 10000'));
  expect(changes.touchesRange(cursor - 1000, cursor + 1000)).toBe(false);
});
