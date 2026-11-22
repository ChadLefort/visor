import { expect, test } from 'bun:test';

import { EditorState } from '@codemirror/state';

import { markThreads, threadGutter, threadsAt } from './thread-markers';

const stateWith = (text: string) =>
  EditorState.create({ doc: text, extensions: threadGutter(() => undefined) });

test('threads starting on the same line share its marker, and follow it as lines are added above', () => {
  const state = stateWith('one\ntwo\nthree').update({
    effects: markThreads([
      { id: 'a', line: 2, resolved: false },
      { id: 'b', line: 2, resolved: true },
      { id: 'c', line: 9, resolved: false },
    ]),
  }).state;

  expect(threadsAt({ state }, state.doc.line(2).from)).toEqual(['a', 'b']);
  expect(threadsAt({ state }, state.doc.line(3).from)).toEqual(['c']);
  expect(threadsAt({ state }, state.doc.line(1).from)).toEqual([]);

  const moved = state.update({ changes: { from: 0, insert: 'zero\n' } }).state;

  expect(threadsAt({ state: moved }, moved.doc.line(3).from)).toEqual(['a', 'b']);
});
