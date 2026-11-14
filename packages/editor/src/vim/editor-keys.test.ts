import { expect, test } from 'bun:test';

import {
  EDITOR_KEYS,
  nextEditorKeys,
  type PendingKeys,
  SURROUND_READ,
  SURROUND_READ_TAG,
  TEXT_OBJECT_KEYS,
} from './editor-keys';
import { TEXT_OBJECTS } from './vim-text-objects';

const after = (typed: string, state: PendingKeys['state'] = 'normal') =>
  nextEditorKeys({ typed, state }).map(({ keys }) => keys);

test('g, [ and ] offer what can finish them, one key at a time', () => {
  const afterG = after('g');

  for (const key of ['d', 'c', 'g', 'u']) expect(afterG).toContain(key);

  // Only the next key, never the rest of a longer command.
  expect(afterG.filter((keys) => keys.length !== 1)).toEqual([]);
  expect(after(']')).toContain('d');
  expect(after('[')).toEqual(after(']'));
});

test('z offers the fold keys', () => {
  for (const key of ['a', 'c', 'o']) expect(after('z')).toContain(key);
});

test('visual mode only offers what works there', () => {
  const visual = after('g', 'visual');

  // Commenting works on a selection; going to a definition doesn't.
  expect(visual).toContain('c');
  expect(visual).not.toContain('d');
  expect(visual.filter((keys) => !after('g').includes(keys))).toEqual([]);
  expect(after(']', 'visual')).toEqual([]);
});

test('a count doesn’t hide them', () => {
  expect(after('3g')).toEqual(after('g'));
  expect(after('2a', 'operator')).toEqual(after('a', 'operator'));
});

test('nothing typed, or something nothing starts with, offers nothing', () => {
  expect(after('')).toEqual([]);
  expect(after('Z')).toEqual([]);
});

test('after an operator or in visual mode it’s the text objects', () => {
  expect(after('', 'operator')).toEqual(['a', 'i']);
  expect(after('a', 'operator')).toEqual(TEXT_OBJECT_KEYS.map(({ keys }) => keys));
  expect(after('i', 'visual')).toEqual(TEXT_OBJECT_KEYS.map(({ keys }) => keys));
});

test('a two-key operator says which key means this line', () => {
  expect(
    nextEditorKeys({ typed: '', state: 'operator', line: 's' }).map(({ keys }) => keys),
  ).toEqual(['s', 'a', 'i']);
});

test('an operator’s motions aren’t mistaken for the keys that start with them', () => {
  expect(after('g', 'operator')).toEqual([]);
});

test('every text object listed is one Vim has here', () => {
  const vims = ['w', '(', '[', '{', '<', 't', 'p', 's'];

  expect(TEXT_OBJECT_KEYS.map(({ keys }) => keys).toSorted()).toEqual(
    [...TEXT_OBJECTS, ...vims].toSorted(),
  );
});

test('every key is unique', () => {
  const keys = EDITOR_KEYS.map((key) => key.keys);

  expect(new Set(keys).size).toBe(keys.length);
});

test('d, c and y offer surround, and surround offers what it takes', () => {
  const next = (pending: PendingKeys) => nextEditorKeys(pending).map(({ keys }) => keys);

  expect(next({ typed: '', state: 'operator', operator: 'delete' })).toEqual(['s', 'a', 'i']);
  expect(next({ typed: '', state: 'operator', operator: 'yank' })).toEqual(['s', 'a', 'i']);
  expect(next({ typed: '', state: 'operator', operator: 'surroundAdd', line: 's' })).toEqual([
    's',
    'a',
    'i',
  ]);
  expect(next({ typed: '', state: 'operator', operator: 'toggleComment', line: 'c' })).toEqual([
    'c',
    'a',
    'i',
  ]);
  expect(next({ typed: SURROUND_READ, state: 'normal' })).toContain('t');
  expect(next({ typed: SURROUND_READ_TAG, state: 'normal' })).toEqual([]);
});
