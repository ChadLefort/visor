import { expect, test } from 'bun:test';

import {
  searchAddress,
  SearchEngineIdSchema,
  searchEngineOf,
  typedAddress,
  typedDestination,
} from './search-engine';
import cases from './search-engine.fixtures.json';

test.each(cases.typed)('$name', ({ typed, address }) => {
  expect(typedAddress(typed) ?? null).toBe(address);
});

test.each(cases.searches)('$engine escapes the words', ({ engine, words, address }) => {
  expect(searchAddress(searchEngineOf(engine), words)).toBe(address);
});

test.each(cases.engines)('$name', ({ saved, engine }) => {
  expect(searchEngineOf(saved).id).toBe(SearchEngineIdSchema.parse(engine));
});

test('typed text opens its address, or searches the chosen engine', () => {
  const google = searchEngineOf('google');

  expect(typedDestination('localhost:3000', google)).toBe('http://localhost:3000');
  expect(typedDestination('portal gun', google)).toBe(
    'https://www.google.com/search?q=portal%20gun',
  );
});
