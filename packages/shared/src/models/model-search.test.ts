import { expect, test } from 'bun:test';

import { modelMatches } from './model-search';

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
