import { expect, test } from 'bun:test';

import { hasMixedEndings, usesCrlf } from './line-endings';

test('what a save can write back isn’t mixed', () => {
  expect(hasMixedEndings('one\ntwo\n')).toBe(false);
  expect(hasMixedEndings('one\r\ntwo\r\n')).toBe(false);
  expect(hasMixedEndings('no endings')).toBe(false);
});

test('more than one kind is, and so is old Mac’s, which a save would change', () => {
  expect(hasMixedEndings('one\r\ntwo\n')).toBe(true);
  expect(hasMixedEndings('one\ntwo\r')).toBe(true);
  expect(hasMixedEndings('one\rtwo\r')).toBe(true);
});

test('CRLF is noticed', () => {
  expect(usesCrlf('one\r\ntwo')).toBe(true);
  expect(usesCrlf('one\ntwo')).toBe(false);
});
