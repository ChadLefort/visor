import { expect, test } from 'bun:test';

import { indentUnit } from '@codemirror/language';
import { EditorState } from '@codemirror/state';

import { guidesOn } from './guide-depth';

const guides = (doc: string, unit = '  ', tabSize = 4) => {
  const state = EditorState.create({
    doc,
    extensions: [indentUnit.of(unit), EditorState.tabSize.of(tabSize)],
  });

  return Array.from({ length: state.doc.lines }, (_, index) =>
    guidesOn(state, state.doc.line(index + 1)),
  );
};

test('each level of indentation has a guide', () => {
  expect(guides('a\n  b\n    c\n   d')).toEqual([0, 1, 2, 1]);
});

test('tabs count as the tab size, in units of the file’s indent', () => {
  expect(guides('a\n\tb\n\t\tc', '\t', 4)).toEqual([0, 1, 2]);
  expect(guides('\tb', '  ', 4)).toEqual([2]);
});

test('a blank line takes the shallower of the code around it, so guides join up', () => {
  expect(guides('    a\n\n  b')).toEqual([2, 1, 1]);
  expect(guides('a\n\n\n  b\n')).toEqual([0, 0, 0, 1, 0]);
});

test('a blank line doesn’t look far: distant code can’t cost much', () => {
  expect(guides(`  a${'\n'.repeat(200)}  b`)[100]).toBe(0);
});
