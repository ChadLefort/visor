import { expect, test } from 'bun:test';

import { findModel, modelMatches } from './model-search';
import fixtures from './model-search.fixtures.json';

const model = { provider: 'anthropic', id: 'claude-opus-5-5', name: 'Claude Opus 5.5 [1m]' };

test('matching preserves literal commands, picker terms and punctuation-free mention handles', () => {
  expect(modelMatches(model, 'Opus 5.5 [1m]', 'literal')).toBe(true);
  expect(modelMatches(model, '.*', 'literal')).toBe(false);
  expect(modelMatches(model, '[1m] claude', 'literal')).toBe(false);
  expect(modelMatches(model, 'anthropic', 'literal')).toBe(false);
  expect(modelMatches(model, '5.5 anthropic', 'words')).toBe(true);
  expect(modelMatches(model, 'opus-5.5', 'words')).toBe(false);
  expect(modelMatches(model, 'opus-5.5', 'handle')).toBe(true);
  expect(modelMatches(model, 'anthropic/claude-opus', 'handle')).toBe(true);
  expect(modelMatches(model, ' ', 'words')).toBe(true);
});

test.each(fixtures.mentions)('@$query mentions $found', ({ query, found }) => {
  expect(
    fixtures.models.filter((model) => modelMatches(model, query, 'handle')).map(({ id }) => id),
  ).toEqual(found);
});

test.each(fixtures.words)('the picker filter "$query" finds $found', ({ query, found }) => {
  expect(
    fixtures.models.filter((model) => modelMatches(model, query, 'words')).map(({ id }) => id),
  ).toEqual(found);
});

test.each(fixtures.cases)('/model finds $found for "$typed"', ({ typed, found }) => {
  expect(findModel(fixtures.models, typed)?.id ?? null).toBe(found);
});
