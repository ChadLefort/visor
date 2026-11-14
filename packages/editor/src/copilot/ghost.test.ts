import { expect, test } from 'bun:test';

import { EditorSelection, EditorState, Text } from '@codemirror/state';

import { type Ghost, ghostField, ghostFor, nextWord, showGhost } from './ghost';

const at = (line: number, character: number) => ({ line, character });

const suggestion = (insertText: string, start = at(0, 0), end = start) => ({
  insertText,
  range: { start, end },
  command: { command: 'github.copilot.didAcceptCompletionItem', arguments: ['id'] },
});

test('a suggestion shows only what’s still to come, and not what the line already ends with', () => {
  const doc = Text.of(['const total = sum()']);
  const head = 'const total = sum('.length;

  expect(
    ghostFor(doc, suggestion('const total = sum(a, b)', at(0, 0), at(0, 19)), head),
  ).toMatchObject({ from: 0, at: head, to: head, rest: 'a, b' });

  // One that rewrites what's after the cursor replaces it when taken.
  expect(
    ghostFor(doc, suggestion('const total = sum(a, b);', at(0, 0), at(0, 19)), head),
  ).toMatchObject({ at: head, to: 19, rest: 'a, b);' });

  // Gone another way, or nothing left to add.
  expect(ghostFor(doc, suggestion('let x', at(0, 0), at(0, 19)), head)).toBeUndefined();
  expect(ghostFor(doc, suggestion('const total = sum(', at(0, 0)), head)).toBeUndefined();
  expect(ghostFor(doc, suggestion('x', at(0, 19)), head)).toBeUndefined();
  expect(ghostFor(Text.of(['a']), suggestion('a\r\nb', at(0, 0), at(0, 1)), 1)?.rest).toBe('\nb');
});

const showing = (text: string, rest: string) => {
  const state = EditorState.create({
    doc: text,
    selection: { anchor: text.length },
    extensions: ghostField,
  });

  const ghost: Ghost = {
    item: suggestion(text + rest),
    from: 0,
    at: text.length,
    to: text.length,
    rest,
  };

  return state.update({ effects: showGhost.of(ghost) }).state;
};

test('typing what it suggests keeps the rest, and anything else takes it away', () => {
  const state = showing('fun', 'ction go()');
  const typed = state.update({ changes: { from: 3, insert: 'ct' }, selection: { anchor: 5 } });

  expect(typed.state.field(ghostField)).toMatchObject({ at: 5, rest: 'ion go()' });

  const other = state.update({ changes: { from: 3, insert: 'x' }, selection: { anchor: 4 } });
  const moved = state.update({ selection: { anchor: 1 } });
  const elsewhere = state.update({ changes: { from: 0, insert: 'a' }, selection: { anchor: 4 } });

  const all = state.update({
    changes: { from: 3, insert: 'ction go()' },
    selection: { anchor: 13 },
  });

  // Selecting text, even ending at the suggestion, or adding a second cursor.
  const selected = state.update({ selection: { anchor: 0, head: 3 } });

  const cursors = state.update({
    selection: EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(3)], 1),
  });

  for (const after of [other, moved, elsewhere, all, selected, cursors])
    expect(after.state.field(ghostField)).toBeNull();

  expect(state.update({ effects: showGhost.of(null) }).state.field(ghostField)).toBeNull();
});

test('the next word takes the space before it, or a run of symbols', () => {
  expect(nextWord(' total = 1')).toBe(' total');
  expect(nextWord('(a, b)')).toBe('(');
  expect(nextWord('\n  return')).toBe('\n  return');
  expect(nextWord('   ')).toBe('   ');
});
