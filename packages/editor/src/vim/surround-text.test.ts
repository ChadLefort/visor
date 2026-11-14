import { expect, test } from 'bun:test';

import {
  addSurrounding,
  changeSurrounding,
  deleteSurrounding,
  delimitersOf,
  findSurrounding,
  renameSurroundingTag,
  type SurroundEdit,
  tagDelimiters,
} from './surround-text';

const applied = (text: string, { changes }: SurroundEdit) =>
  changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );

// The cursor is where the bar is.
const at = (marked: string) => ({ text: marked.replace('|', ''), place: marked.indexOf('|') });

const removed = (key: string, marked: string) => {
  const { text, place } = at(marked);
  const found = findSurrounding(key, text, place);

  return found && applied(text, deleteSurrounding(found));
};

test.each([
  ['(', '(  a|b  )', 'ab'],
  [')', '(  a|b  )', '  ab  '],
  ['b', '(a|b)', 'ab'],
  ['[', '[ a|b ]', 'ab'],
  [']', '[a|b]', 'ab'],
  ['{', '{ a|b }', 'ab'],
  ['B', '{a|b}', 'ab'],
  ['"', 'x "a|b" y', 'x ab y'],
  ["'", "x 'a|b' y", 'x ab y'],
  ['`', '`a|b`', 'ab'],
  ['q', 'x "a|b" y', 'x ab y'],
  ['>', '<a|b>', 'ab'],
  ['a', '<a|b>', 'ab'],
  ['*', '*a|b*', 'ab'],
  ['t', '<div class="a">a|b</div>', 'ab'],
  ['t', '<a><b>x|y</b></a>', '<a>xy</a>'],
  ['t', '<a><br>x|y</a>', '<br>xy'],
])('ds%s on %s leaves %s', (key, marked, result) => {
  expect(removed(key, marked)).toBe(result);
});

test('the innermost of a kind wins, and other kinds are looked through', () => {
  expect(removed('(', '(a (b|c) d)')).toBe('(a bc d)');
  expect(removed('(', '(a [b|c] d)')).toBe('a [bc] d');
});

test('the next one on the line counts, and none further away', () => {
  expect(removed('"', '|x "a" y')).toBe('x a y');
  expect(removed('(', '|x (a) y')).toBe('x a y');
  expect(removed('"', '|x\n"a"')).toBeUndefined();
  expect(removed('(', '|x\n(a)')).toBeUndefined();
  expect(removed('t', '|x\n<a>b</a>')).toBeUndefined();
  expect(removed('t', '|x <a>b</a>')).toBe('x b');
});

test('a bracket can span lines around the cursor', () => {
  expect(removed('(', '(\n  a|b\n)')).toBe('\n  ab\n');
});

test('nothing there, or a key with no meaning, finds nothing', () => {
  expect(removed('(', 'a|b')).toBeUndefined();
  expect(removed('z', 'a|b')).toBeUndefined();
});

test('a tag’s attributes can hold what looks like the end of it', () => {
  expect(removed('t', '<a href="x>y" on={() => 1}>|b</a>')).toBe('b');
});

test('what keys put around text', () => {
  expect(delimitersOf(')')).toEqual({ open: '(', close: ')' });
  expect(delimitersOf('(')).toEqual({ open: '( ', close: ' )' });
  expect(delimitersOf('B')).toEqual({ open: '{', close: '}' });
  expect(delimitersOf('"')).toEqual({ open: '"', close: '"' });
  expect(delimitersOf('*')).toEqual({ open: '*', close: '*' });
  expect(delimitersOf('z')).toBeUndefined();
  expect(delimitersOf('\n')).toBeUndefined();
  expect(tagDelimiters('div class="a"')).toEqual({ open: '<div class="a">', close: '</div>' });
  expect(tagDelimiters('  ')).toBeUndefined();
  expect(tagDelimiters('1x')).toBeUndefined();
});

test('changing keeps what’s inside', () => {
  const { text, place } = at('"a|b"');
  const found = findSurrounding('"', text, place);

  expect(found && applied(text, changeSurrounding(found, { open: '(', close: ')' }))).toBe('(ab)');
});

test('renaming a tag keeps its attributes', () => {
  const { text, place } = at('<div class="a">a|b</div>');
  const found = findSurrounding('t', text, place);

  expect(found && applied(text, renameSurroundingTag(found, 'p'))).toBe('<p class="a">ab</p>');
});

test('adding goes around the range, and a line’s goes inside its indent and line break', () => {
  const pair = { open: '(', close: ')' };
  const text = '  one two\nnext\n';

  expect(applied(text, addSurrounding(text, { from: 2, to: 5 }, pair))).toBe('  (one) two\nnext\n');

  const line = addSurrounding(text, { from: 0, to: 10 }, pair, true);

  expect(applied(text, line)).toBe('  (one two)\nnext\n');
  expect(line.cursor).toBe(2);
});
