import { expect, test } from 'bun:test';

import { findTextObject } from './vim-text-objects';

// `|` marks the cursor in the text, and the result is the text the object covers.
const covered = (object: string, inner: boolean, marked: string) => {
  const at = marked.indexOf('|');
  const text = marked.replace('|', '');
  const range = findTextObject(object, inner, { text, at });

  return range && text.slice(range.from, range.to);
};

test('q takes the quotes around the cursor, of any kind', () => {
  expect(covered('q', false, `say "he|llo" now`)).toBe('"hello"');
  expect(covered('q', true, `say 'he|llo' now`)).toBe('hello');
  expect(covered('q', true, 'say `he|llo` now')).toBe('hello');
});

test('q takes the innermost quotes when they nest, and skips escaped ones', () => {
  expect(covered('q', true, `"outer 'in|ner' outer"`)).toBe('inner');
  expect(covered('q', true, String.raw`"a \" b|c"`)).toBe(String.raw`a \" bc`);
});

test('with none around the cursor it takes the next, then the last, as mini.ai does', () => {
  expect(covered('q', true, `|const a = "next";`)).toBe('next');
  expect(covered('q', true, `"last" and then |nothing`)).toBe('last');
  expect(covered('b', true, `|call(next)`)).toBe('next');
  expect(covered('q', true, '|no quotes at all')).toBeUndefined();
});

test('an apostrophe doesn’t pair across lines, but a template string spans them', () => {
  expect(covered("'", true, `it's\nno|t 'this'`)).toBe('this');
  expect(covered('`', true, '`one\ntw|o`')).toBe('one\ntwo');
});

test('b takes the nearest bracket of any kind', () => {
  expect(covered('b', true, 'f(a, [b|c], d)')).toBe('bc');
  expect(covered('b', false, 'f(a, [b|c], d)')).toBe('[bc]');
  expect(covered('b', true, '{ a: (1), |b: 2 }')).toBe(' a: (1), b: 2 ');
});

test('a takes one argument, ignoring commas nested in brackets and strings', () => {
  expect(covered('a', true, 'f(one, tw|o, three)')).toBe('two');
  expect(covered('a', true, 'f(one, g(a, b|), three)')).toBe('b');
  expect(covered('a', true, 'f(on|e, "x, y", z)')).toBe('one');
  expect(covered('a', true, 'f(one, "x|, y", z)')).toBe('"x, y"');
});

test('around an argument takes a comma with it, so deleting it leaves the rest tidy', () => {
  expect(covered('a', false, 'f(on|e, two)')).toBe('one, ');
  expect(covered('a', false, 'f(one, tw|o, three)')).toBe('two, ');
  expect(covered('a', false, 'f(one, tw|o)')).toBe(', two');
  expect(covered('a', false, 'f(on|ly)')).toBe('only');
});

test('u takes a call with its dots, and U without them', () => {
  expect(covered('u', false, 'x = foo.ba|r(1) + 2')).toBe('foo.bar(1)');
  expect(covered('U', false, 'x = foo.ba|r(1) + 2')).toBe('bar(1)');
  expect(covered('u', true, 'x = foo.bar(|1) + 2')).toBe('1');
  expect(covered('u', true, 'if (|x)')).toBeUndefined();
});

test('d takes digits, and e one part of a name', () => {
  expect(covered('d', true, 'port 15|432 open')).toBe('15432');
  expect(covered('e', true, 'getUs|erName')).toBe('User');
  expect(covered('e', true, 'snake_ca|se_name')).toBe('case');
  expect(covered('e', true, 'HTTP|Server')).toBe('Server');
});

test('g takes the whole file, or inside it without the blank lines around it', () => {
  expect(covered('g', false, '\n\none|\ntwo\n\n')).toBe('\n\none\ntwo\n\n');
  expect(covered('g', true, '\n\none|\ntwo\n\n')).toBe('one\ntwo');
});

test('function, class and block objects need a syntax tree, and do nothing without one', () => {
  for (const object of ['f', 'c', 'o'])
    expect(covered(object, false, 'function a() { re|turn 1; }')).toBeUndefined();
});
