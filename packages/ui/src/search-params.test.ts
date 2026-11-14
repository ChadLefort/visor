import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { listOf, listParam, listValue, searchSchema } from './search-params';

const schema = searchSchema({ show: listParam(z.string().check(z.regex(/^[a-z]{1,10}$/)), 3) });

const parse = (show: unknown) => z.parse(schema, { show });

test('a list param keeps one choice plain and several as a list', () => {
  expect(parse('ready')).toEqual({ show: 'ready' });
  expect(parse(['ready'])).toEqual({ show: 'ready' });
  expect(parse(['ready', 'draft'])).toEqual({ show: ['ready', 'draft'] });
});

test('a list param drops bad, repeated and extra choices, and leaves out none', () => {
  expect(parse(['ready', 'Bad!', 4, 'ready', 'draft'])).toEqual({ show: ['ready', 'draft'] });
  expect(parse(['a', 'b', 'c', 'd'])).toEqual({ show: ['a', 'b', 'c'] });
  expect(parse([])).toEqual({});
  expect(parse(['Bad!'])).toEqual({});
  expect(parse('Bad!')).toEqual({});
  expect(parse({ ready: true })).toEqual({});
});

test('choices go into and come out of the address in either form', () => {
  expect(listValue([])).toBeUndefined();
  expect(listValue(['ready'])).toBe('ready');
  expect(listValue(['ready', 'draft'])).toEqual(['ready', 'draft']);
  expect(listOf(undefined)).toEqual([]);
  expect(listOf('ready')).toEqual(['ready']);
  expect(listOf(['ready', 'draft'])).toEqual(['ready', 'draft']);
});
