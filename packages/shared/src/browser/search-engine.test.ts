import { expect, test } from 'bun:test';

import { searchAddress, SearchEngineIdSchema, searchEngineOf, typedAddress } from './search-engine';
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
