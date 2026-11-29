import { expect, test } from 'bun:test';

import { EditorState, Text } from '@codemirror/state';

import { changeAt, changeFrom, findChanges, headLineOf, markLine, revertChange } from './changes';
import type { GitChange } from './changes';
import { splitLines } from './lines';

const lines = (text: string) => text.split('');

const kinds = (head: string, now: string) =>
  findChanges(lines(head), lines(now)).map(({ kind, first, last, old }) => [
    kind,
    first,
    last,
    old.join(''),
  ]);

test('names what changed as gitsigns would, against the lines now', () => {
  expect(kinds('abc', 'abc')).toEqual([]);
  expect(kinds('abc', 'abXc')).toEqual([['added', 3, 3, '']]);
  expect(kinds('abc', 'aXc')).toEqual([['changed', 2, 2, 'b']]);
  expect(kinds('abc', 'ac')).toEqual([['removed', 2, 1, 'b']]);
  expect(kinds('abc', 'bc')).toEqual([['removed', 1, 0, 'a']]);
  expect(kinds('abc', 'ab')).toEqual([['removed', 3, 2, 'c']]);
  expect(kinds('ab', 'abcd')).toEqual([['added', 3, 4, '']]);
});

test('keeps separate changes apart, however far apart they are', () => {
  const head = Array.from({ length: 50_000 }, (_, index) => `line ${index}`);
  const now = head.toSpliced(40_000, 1, 'changed').toSpliced(10, 0, 'new').toSpliced(30_000, 1);

  expect(findChanges(head, now).map(({ kind, first }) => [kind, first])).toEqual([
    ['added', 11],
    ['removed', 30_001],
    ['changed', 40_001],
  ]);
});

test('too many differences read as one change, not a stall', () => {
  const head = Array.from({ length: 5000 }, (_, index) => `old ${index}`);
  const now = Array.from({ length: 5000 }, (_, index) => `new ${index}`);
  const started = performance.now();

  expect(findChanges(['same', ...head, 'end'], ['same', ...now, 'end'])).toEqual([
    { kind: 'changed', first: 2, last: 5001, old: head },
  ]);
  expect(performance.now() - started).toBeLessThan(2000);
});

const revertAll = (text: string, changes: readonly GitChange[]) => {
  const state = EditorState.create({ doc: text });

  return state.update({ changes: changes.map((change) => revertChange(state.doc, change)) }).state
    .doc;
};

test('changes keep the same lines on both sides, and reverting them all gets HEAD back', () => {
  let seed = 7;

  const random = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647;

    return seed % below;
  };

  const sample = () => Array.from({ length: random(14) }, () => 'abcd'.charAt(random(4)));

  for (let round = 0; round < 3000; round += 1) {
    const head = sample();
    const now = sample();
    const changes = findChanges(head, now);
    const removed = changes.reduce((sum, { old }) => sum + old.length, 0);
    const added = changes.reduce((sum, { first, last }) => sum + last - first + 1, 0);

    expect(head.length - removed).toBe(now.length - added);

    // An empty file is still one blank line, in the editor and in `split`.
    if (head.length && now.length) {
      expect(revertAll(now.join('\n'), changes).toString()).toBe(head.join('\n'));
    }
  }
});

test('line endings alone are not a change', () => {
  expect(findChanges(splitLines('a\r\nb\r\n'), splitLines('a\nb\n'))).toEqual([]);
});

const revert = (head: string, now: string) => {
  const doc = Text.of(now.split('\n'));
  const [change] = findChanges(head.split('\n'), now.split('\n'));

  if (!change) throw new Error('Expected a change.');

  return EditorState.create({ doc })
    .update({ changes: revertChange(doc, change) })
    .state.doc.toString();
};

test('a revert puts lines back wherever they were, with or without a last line break', () => {
  for (const [head, now] of [
    ['a\nb\nc\n', 'a\nX\nc\n'],
    ['a\nb\nc\n', 'a\nX\nY\nZ\nc\n'],
    ['a\nb\nc\n', 'a\nc\n'],
    ['a\nb\nc\n', 'b\nc\n'],
    ['a\nb\nc\n', 'a\nb\n'],
    ['a\nb\nc', 'a\nb'],
    ['a\nb', 'a\nb\nc'],
    ['a\nb\n', 'a\nb\nc\n'],
    ['a\nb\n', 'X\na\nb\n'],
    ['a\n', ''],
    ['', 'a\nb\n'],
  ] as const) {
    expect(revert(head, now)).toBe(head);
  }
});

test('a line finds the change marked on it, and a removal marks the line above', () => {
  const changes = findChanges(lines('abcdef'), lines('aXcdf'));
  const [changed, removed] = changes;

  expect(changes.map(markLine)).toEqual([2, 4]);
  expect(changeAt(changes, 2)).toBe(changed as GitChange);
  expect(changeAt(changes, 4)).toBe(removed as GitChange);
  expect(changeAt(changes, 3)).toBeUndefined();
  expect(changeAt(changes, 5)).toBeUndefined();

  const [atTop] = findChanges(lines('ab'), lines('b'));

  expect(atTop && markLine(atTop)).toBe(1);
});

test('next and previous go round the file', () => {
  const changes = findChanges(lines('abcdefg'), lines('aXcdeYg'));

  const firsts = (line: number, direction: 'next' | 'previous') =>
    changeFrom(changes, line, direction)?.first;

  expect(firsts(1, 'next')).toBe(2);
  expect(firsts(2, 'next')).toBe(6);
  expect(firsts(6, 'next')).toBe(2);
  expect(firsts(6, 'previous')).toBe(2);
  expect(firsts(2, 'previous')).toBe(6);
  expect(changeFrom([], 1, 'next')).toBeUndefined();
});

test('a line maps back to HEAD past the changes above it, unless HEAD lacks it', () => {
  const changes = findChanges(lines('abcdef'), lines('aXYcf'));

  expect(headLineOf(changes, 1)).toBe(1);
  expect(headLineOf(changes, 2)).toBeUndefined();
  expect(headLineOf(changes, 3)).toBeUndefined();
  expect(headLineOf(changes, 4)).toBe(3);
  expect(headLineOf(changes, 5)).toBe(6);
  expect(headLineOf([], 9)).toBe(9);
});
