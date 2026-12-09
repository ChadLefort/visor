import { expect, test } from 'bun:test';

import { keptQuote, MAX_QUOTE_LENGTH, quotedMessage, unquoted } from './quote';
import fixtures from './quote.fixtures.json';

test.each(fixtures.kept)('keeps %p trimmed, or nothing', ({ text, kept }) => {
  expect(keptQuote(text)).toBe(kept ?? undefined);
});

test.each(fixtures.messages)(
  'quotes each line above the message',
  ({ quote, content, message }) => {
    expect(quotedMessage(quote, content)).toBe(message);
    expect(unquoted(message)).toBe(content);
  },
);

test('leaves a message with no quote above it whole', () => {
  expect(unquoted('> typed as a quote')).toBe('> typed as a quote');
  expect(unquoted('Why?\n> because\n\nok')).toBe('Why?\n> because\n\nok');
});

test('cuts a long quote', () => {
  expect(keptQuote('a'.repeat(MAX_QUOTE_LENGTH + 50))).toHaveLength(MAX_QUOTE_LENGTH);
});
