import { expect, test } from 'bun:test';

import { paneFileAfter, paneToward } from './code-split';

test('a move only goes across the way the panes are laid out', () => {
  expect(paneToward('right', 'first', 'right')).toBe('second');
  expect(paneToward('right', 'second', 'left')).toBe('first');
  expect(paneToward('right', 'first', 'left')).toBeUndefined();
  expect(paneToward('right', 'second', 'right')).toBeUndefined();
  expect(paneToward('right', 'first', 'down')).toBeUndefined();

  expect(paneToward('below', 'first', 'down')).toBe('second');
  expect(paneToward('below', 'second', 'up')).toBe('first');
  expect(paneToward('below', 'first', 'right')).toBeUndefined();
});

test('a pane stays on its file, follows a rename, or moves to the tab beside it', () => {
  expect(paneFileAfter(['a', 'b'], ['b'], 'b')).toBe('b');
  expect(paneFileAfter(['a', 'b'], ['a', 'c'], 'b')).toBe('c');
  expect(paneFileAfter(['a', 'b', 'c'], ['a', 'c'], 'b')).toBe('c');
  expect(paneFileAfter(['a', 'b'], ['a'], 'b')).toBe('a');
  expect(paneFileAfter(['a'], [], 'a')).toBeUndefined();
  // A file that was never a tab, like the first pane's before its tab opens.
  expect(paneFileAfter([], ['a'], 'b')).toBe('b');
});
