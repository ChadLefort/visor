import { expect, test } from 'bun:test';

import { withQuote } from './useReplyBox';

test('a quote goes after what is already written, a blank line apart', () => {
  expect(withQuote('', '> Hi\n\n')).toBe('> Hi\n\n');
  expect(withQuote('  \n', '> Hi\n\n')).toBe('> Hi\n\n');
  expect(withQuote('Thanks!\n', '> Hi\n\n')).toBe('Thanks!\n\n> Hi\n\n');
});
